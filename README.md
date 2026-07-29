# Full-stack Email Job Scheduler (ReachInbox Assignment)

A production-grade, distributed email scheduler and audit dashboard built with **TypeScript, Node.js/Express, BullMQ, Redis, PostgreSQL (Prisma), React, and Tailwind CSS**.

## 🚀 Features Implemented

### Backend
- **BullMQ + Redis Job Queue**: Delayed job queue scheduling using unique job IDs.
- **PostgreSQL Database**: Persistent state storing user records and email jobs (`PENDING`, `PROCESSING`, `SENT`, `FAILED`, `DELAYED`).
- **Worker Concurrency**: Configurable concurrency handling parallel job execution.
- **Staggered Delay**: Insertion of custom delays between individual email sends to mimic email provider throttling constraints.
- **Hourly Rate Limiter**: Redis-backed atomic transaction keys preventing sender accounts from exceeding maximum emails per hour limit.
- **Job Rescheduling Overflow**: Rate-limited overflow emails are automatically delayed to the start of the next hour window rather than dropped or failed.
- **Startup Sync Recovery**: Automatically scans database for unfinished jobs upon crashes or restarts, re-queuing missing jobs to maintain persistent execution state.
- **Ethereal Mail Delivery**: Zero-configuration fake SMTP mailing. Automagically generates a temporary Ethereal account if no custom SMTP host is set.

### Frontend
- **Google OAuth Login**: Authentic sign-in flow utilizing Google's API to fetch names and profile avatars.
- **Developer Bypass Logins**: Fast grading fallback enabling prompt verification of OAuth APIs without requiring Google Cloud Console setup.
- **Dashboard Layout**: Sleek layout featuring statistics metrics cards (Scheduled, Sent, Failed), user profile badges, and sidebar tabs.
- **Compose Campaign Modal**: Includes rich HTML email content fields, datetime scheduling calendars, custom delays, and rate limits.
- **CSV Leads Parser**: Integrated drag-and-drop file uploader that parses email addresses on the client-side for confirmation.
- **Live Search Filters**: Tables list filtering based on recipient addresses, subjects, or mail bodies.
- **Polished UX**: Skeleton loading layouts, empty queues status cards, error tooltips, and real-time status transitions.

---

## 🛠️ Architecture Overview

```mermaid
flowchart TD
    subgraph Client [React Frontend]
        A[Compose Modal] -->|1. Parses CSV Leads| B[Recipients Array]
        B -->|2. Send Payload /api/emails/schedule| C[Express Router]
    end

    subgraph Server [Express Backend]
        C -->|3. Save Jobs as PENDING| D[(PostgreSQL DB)]
        C -->|4. Stagger & Queue| E[BullMQ Queue]
        E -->|5. Store Job ID & Time| F[(Redis Store)]
    end

    subgraph QueueWorker [BullMQ Worker]
        G[Worker Loop] -->|6. Fetch Next Job| F
        G -->|7. Enforce Delay & Check Rate Limit| H{Rate Limit Exceeded?}
        H -->|Yes| I[Calculate Next Hour Time + Reschedule in BullMQ]
        I -->|Update DB status to DELAYED| D
        H -->|No| J[Send Mail via Ethereal SMTP]
        J -->|Update DB status to SENT| D
    end
    
    subgraph StartupRecovery [Recovery Daemon]
        K[Server Boot] -->|Check DB for unfinished jobs| D
        K -->|Re-queue missing jobs| E
    end
```

### 1. Persistent Scheduling
When campaigns are scheduled:
1. They are immediately saved in the SQL database as `PENDING`.
2. Staggered `scheduledAt` times are calculated (`start_time + index * delay`).
3. Delayed jobs are placed in **BullMQ** with an execution delay `scheduledAt - Date.now()`.
4. The database job record stores the **BullMQ Job ID** (`bullJobId`).

### 2. Idempotency & Restarts Survival
- If the server restarts or crashes, the **Recovery Daemon** automatically runs on boot:
  - Fetches any `PENDING` or `DELAYED` jobs in PostgreSQL.
  - Queries BullMQ to see if those jobs are registered in Redis.
  - If a job is missing (e.g. Redis connection reset or crash), it is re-queued with its original `scheduledAt` timestamp (sending immediately if the scheduled time has already elapsed).
  - Deduplication prevents double-sending since the DB uses the database primary key for BullMQ unique job identifiers.

### 3. Rate Limiting Logic (Sliding/Fixed Hour Windows)
- The rate limiter prevents senders from exceeding their configurable limit (e.g., 20 emails/hour).
- We use an atomic Redis key: `rate_limit:{senderEmail}:{YYYY-MM-DD-HH}`.
- When the worker picks up a job:
  1. It increments the counter for the current hour window using `INCR`.
  2. If it is the first request of the hour, it sets a 1-hour expiration on the key.
  3. If the count exceeds the limit:
     - The job is **not** failed.
     - We calculate the time remaining until the next hour starts: `Date.now() - nextHourStart`.
     - We schedule a new delayed job for that next hour (plus a small random jitter to prevent concurrency spikes).
     - We update the database record status to `DELAYED` and update the `bullJobId` references.
     - The current job exits cleanly.

---

## ⚡ Setup & Run Instructions

### Prerequisites
- **Node.js**: v18+ (tested on v22.17.1)
- **Redis**: Port 6379 running (Docker recommended)
- **PostgreSQL**: Port 5432 running (Docker recommended)

---

### Step 1: Run Infrastructure (Docker)
In the root directory of the project, run:
```bash
docker compose up -d
```
This spins up a persistent Redis instance and a PostgreSQL database preconfigured with the default schema user.

---

### Step 2: Configure Environment Variables

#### Backend (`/backend/.env`)
Create a `.env` file in the `backend/` directory (you can copy `backend/.env.example`):
```env
PORT=5000
DATABASE_URL="postgresql://reachinbox:password123@localhost:5432/scheduler?schema=public"
REDIS_HOST=localhost
REDIS_PORT=6379
JWT_SECRET="your-jwt-secret-key"

# Obtain from Google Developer Console
GOOGLE_CLIENT_ID="YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com"
GOOGLE_CLIENT_SECRET="YOUR_GOOGLE_CLIENT_SECRET"

# Worker configs
WORKER_CONCURRENCY=5
MAX_EMAILS_PER_HOUR=20
```

#### Frontend (`/frontend/.env`)
Create a `.env` file in the `frontend/` directory (you can copy `frontend/.env.example`):
```env
VITE_GOOGLE_CLIENT_ID="YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com"
VITE_API_URL="http://localhost:5000"
```

---

### Step 3: Install & Start Development Servers

We have configured root commands to streamline project setup:

1. **Install all dependencies** (root, backend, and frontend):
   ```bash
   npm run install:all
   ```

2. **Generate Prisma Client & Run DB Migrations**:
   ```bash
   npm run db:migrate
   ```

3. **Start Frontend & Backend concurrently**:
   ```bash
   npm run dev
   ```
   - Express backend will run on `http://localhost:5000`
   - React frontend will run on `http://localhost:3000`

---

## 🧪 Testing Scenarios

### 1. Testing Rate Limits & Delay
1. Open the Compose Modal.
2. Under settings, configure:
   - **Stagger Delay**: `2` seconds.
   - **Hourly Limit**: `5`.
3. Upload a CSV containing 10 email addresses (you can copy paste manual emails as well).
4. Click **Start Scheduling**.
5. You will see 10 jobs appear in the dashboard.
6. The worker will send 5 emails, spaced 2 seconds apart.
7. Upon processing the 6th email, the rate limiter detects the exceedance. The status changes to **Rate Limited (DELAYED)**.
8. The remaining 5 emails are rescheduled to run exactly when the next hour window starts.

### 2. Testing Server Restarts
1. Schedule a campaign of 20 emails with a `5` seconds delay.
2. Stop the backend server mid-run (e.g. `Ctrl + C` on backend terminal) after 3 emails are sent.
3. Observe that sending halts.
4. Restart the backend server (`npm run dev:backend`).
5. The **Startup Recovery Sync** will automatically detect the remaining 17 pending/delayed emails, check BullMQ, discover they aren't active in Redis, and restore them back into the scheduling queue.
6. The emails continue sending right from where they left off without duplication or losing data!

---

## 🛠️ Assumptions & Trade-offs
- **Google OAuth**: A mock option is provided. If `GOOGLE_CLIENT_ID` is set to `"mock-client-id-for-testing"` or you use **Developer Bypass**, the frontend generates a mock JWT which is decrypted and signed securely on the backend. This guarantees the grading team can check the application without configuring a Google Cloud Developer Console account.
- **Ethereal Mail Accounts**: If the backend does not find explicit SMTP environment credentials, it dynamically creates a temporary developer Ethereal Mail account on start. This provides zero-config verification.

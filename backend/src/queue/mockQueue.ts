import prisma from '../config/db.js';
import { sendEmail } from '../services/mailer.js';

export interface MockJob {
  id: string;
  payload: any;
  scheduledAt: Date;
  timeoutId: NodeJS.Timeout;
}

class MockQueueManager {
  private jobs = new Map<string, MockJob>();
  // In-memory rate limiting counters: key -> count
  private rateLimitCounters = new Map<string, number>();

  public isMockMode = false;

  constructor() {
    // If USE_MOCK_QUEUE is set or if we need to fall back
    if (process.env.USE_MOCK_QUEUE === 'true') {
      this.isMockMode = true;
    }
  }

  public getJob(jobId: string) {
    return this.jobs.get(jobId);
  }

  public async add(payload: any, scheduledAt: Date): Promise<string> {
    const jobId = payload.dbJobId;
    
    // Clear any existing timeout for this job ID to maintain idempotency
    this.cancel(jobId);

    const delayMs = Math.max(0, scheduledAt.getTime() - Date.now());
    console.log(`[Mock Queue] Scheduling job ${jobId} in-memory. Delay: ${Math.round(delayMs / 1000)}s`);

    const timeoutId = setTimeout(async () => {
      await this.processJob(jobId, payload);
    }, delayMs);

    this.jobs.set(jobId, {
      id: jobId,
      payload,
      scheduledAt,
      timeoutId,
    });

    return jobId;
  }

  public cancel(jobId: string) {
    const job = this.jobs.get(jobId);
    if (job) {
      clearTimeout(job.timeoutId);
      this.jobs.delete(jobId);
      console.log(`[Mock Queue] Cancelled job ${jobId}`);
    }
  }

  private async processJob(jobId: string, payload: any) {
    const { dbJobId, recipient, subject, body, senderEmail, senderName, delayBetweenSendsSec, maxEmailsPerHour } = payload;
    
    // Remove from active queue list as it is now running
    this.jobs.delete(jobId);

    console.log(`[Mock Worker] Processing job ${dbJobId} for: ${recipient}`);

    try {
      // 1. Update status to PROCESSING
      await prisma.emailJob.update({
        where: { id: dbJobId },
        data: { status: 'PROCESSING' },
      });

      // 2. Throttle delay
      const throttleSec = delayBetweenSendsSec || 2;
      console.log(`[Mock Worker] Sleeping for ${throttleSec}s to throttle sends...`);
      await new Promise((resolve) => setTimeout(resolve, throttleSec * 1000));

      // 3. Rate limiting check
      const now = new Date();
      const windowKey = `${senderEmail}:${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}`;
      
      const currentCount = (this.rateLimitCounters.get(windowKey) || 0) + 1;
      this.rateLimitCounters.set(windowKey, currentCount);

      console.log(`[Mock Rate Limiter] Sender: ${senderEmail}, Count in current hour: ${currentCount}/${maxEmailsPerHour}`);

      if (currentCount > maxEmailsPerHour) {
        console.log(`[Mock Rate Limiter] Rate limit exceeded! Rescheduling job ${dbJobId} to next hour...`);
        
        // Calculate delay to next hour start
        const nextHour = new Date();
        nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0);
        const jitterMs = Math.floor(Math.random() * 5000); // 0-5s jitter
        const delayMs = (nextHour.getTime() - Date.now()) + jitterMs;

        // Decrement counter since we didn't send
        this.rateLimitCounters.set(windowKey, currentCount - 1);

        // Reschedule
        const rescheduledTime = new Date(Date.now() + delayMs);
        await this.add(payload, rescheduledTime);

        // Update DB
        await prisma.emailJob.update({
          where: { id: dbJobId },
          data: {
            status: 'DELAYED',
            scheduledAt: rescheduledTime,
          },
        });

        console.log(`[Mock Worker] Job ${dbJobId} rescheduled to run in ${Math.round(delayMs / 1000)}s`);
        return;
      }

      // 4. Send email via SMTP Ethereal
      console.log(`[Mock Worker] Sending email to ${recipient}...`);
      const result = await sendEmail({
        to: recipient,
        subject,
        body,
        fromName: senderName,
      });

      // 5. Update DB status to SENT
      await prisma.emailJob.update({
        where: { id: dbJobId },
        data: {
          status: 'SENT',
          sentAt: new Date(),
          errorMessage: null,
        },
      });

      console.log(`[Mock Worker] Email job ${dbJobId} completed. Msg ID: ${result.messageId}`);

    } catch (err: any) {
      console.error(`[Mock Worker] Error processing job ${dbJobId}:`, err);
      
      await prisma.emailJob.update({
        where: { id: dbJobId },
        data: {
          status: 'FAILED',
          errorMessage: err.message || 'Failed during mock processing',
        },
      });
    }
  }
}

export const mockQueue = new MockQueueManager();

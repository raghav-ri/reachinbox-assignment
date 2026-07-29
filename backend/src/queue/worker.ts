import { Worker, Job } from 'bullmq';
import Redis from 'ioredis';
import dotenv from 'dotenv';
import { redisConnection } from '../config/redis.js';
import prisma from '../config/db.js';
import { sendEmail } from '../services/mailer.js';
import { emailQueue, EmailJobPayload, useMockQueue } from './queue.js';

dotenv.config();

// Create a separate Redis connection for rate limiting counters
let redisClient: Redis | null = null;
if (!useMockQueue) {
  redisClient = new Redis({
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    maxRetriesPerRequest: null,
  });
}

const defaultConcurrency = parseInt(process.env.WORKER_CONCURRENCY || '5', 10);

export function setupWorker() {
  if (useMockQueue || !redisClient) {
    console.log('[Worker] Running in In-Memory Mock Queue Mode. Skipping BullMQ Worker setup.');
    return null;
  }

  console.log(`Setting up BullMQ Worker with concurrency: ${defaultConcurrency}`);
  
  const client = redisClient;

  const worker = new Worker(
    'EmailQueue',
    async (job: Job<EmailJobPayload>) => {
      const {
        dbJobId,
        recipient,
        subject,
        body,
        senderEmail,
        senderName,
        delayBetweenSendsSec,
        maxEmailsPerHour,
      } = job.data;

      console.log(`[Worker] Processing Job ${job.id} for recipient: ${recipient}`);

      try {
        // 1. Update DB status to PROCESSING
        await prisma.emailJob.update({
          where: { id: dbJobId },
          data: { status: 'PROCESSING' },
        });

        // 2. Enforce minimum delay between emails (throttling)
        const throttleDelayMs = (delayBetweenSendsSec || 2) * 1000;
        console.log(`[Worker] Sleeping for ${delayBetweenSendsSec}s to throttle sends...`);
        await new Promise((resolve) => setTimeout(resolve, throttleDelayMs));

        // 3. Enforce Hourly Rate Limiting
        // Window key: rate_limit:emails:{senderEmail}:{yyyy-mm-dd-HH}
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const hour = String(now.getHours()).padStart(2, '0');
        const windowKey = `rate_limit:${senderEmail}:${year}-${month}-${day}-${hour}`;

        // Increment count in Redis
        const currentCount = await client.incr(windowKey);
        
        // Set expiry if key is new (3605 seconds = slightly over 1 hour)
        if (currentCount === 1) {
          await client.expire(windowKey, 3605);
        }

        console.log(`[Rate Limiter] Sender: ${senderEmail}, Count in current hour: ${currentCount}/${maxEmailsPerHour}`);

        if (currentCount > maxEmailsPerHour) {
          console.log(`[Rate Limiter] Rate limit exceeded! Rescheduling job ${dbJobId} to next hour...`);
          
          // Calculate time remaining until the next hour
          const nextHour = new Date();
          nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0);
          
          // Add a small random jitter (0 to 15 seconds) to spread the load when next hour starts
          const jitterMs = Math.floor(Math.random() * 15000);
          const delayMs = (nextHour.getTime() - Date.now()) + jitterMs;

          // Decrement the counter since we didn't actually send the email in this window
          await client.decr(windowKey);

          // Add a new delayed job with unique jobId to avoid duplicates while delaying
          const newJobId = `resched-${dbJobId}-${Date.now()}`;
          const newBullJob = await emailQueue!.add(
            'send-email',
            job.data,
            { delay: delayMs, jobId: newJobId }
          );

          // Update DB state to DELAYED and set next scheduled run time
          await prisma.emailJob.update({
            where: { id: dbJobId },
            data: {
              status: 'DELAYED',
              scheduledAt: new Date(Date.now() + delayMs),
              bullJobId: newBullJob.id,
            },
          });

          console.log(`[Worker] Job ${dbJobId} successfully rescheduled in BullMQ (Job ID: ${newBullJob.id}) to run in ${Math.round(delayMs / 1000)}s`);
          return { status: 'DELAYED', nextAttemptInMs: delayMs };
        }

        // 4. Send the email via Ethereal SMTP
        console.log(`[Worker] Sending email to ${recipient}...`);
        const sendResult = await sendEmail({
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

        console.log(`[Worker] Email job ${dbJobId} sent successfully! Message ID: ${sendResult.messageId}`);
        return { status: 'SENT', messageId: sendResult.messageId, previewUrl: sendResult.previewUrl };

      } catch (err: any) {
        console.error(`[Worker] Error processing email job ${dbJobId}:`, err);

        // Update DB status to FAILED
        await prisma.emailJob.update({
          where: { id: dbJobId },
          data: {
            status: 'FAILED',
            errorMessage: err.message || 'Unknown error occurred during processing',
          },
        });

        throw err; // Let BullMQ mark the job as failed
      }
    },
    {
      connection: redisConnection,
      concurrency: defaultConcurrency,
    }
  );

  worker.on('active', (job) => {
    console.log(`[Worker] Job ${job.id} has started processing`);
  });

  worker.on('completed', (job, result) => {
    console.log(`[Worker] Job ${job.id} completed. Result:`, result);
  });

  worker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed with error:`, err);
  });

  return worker;
}

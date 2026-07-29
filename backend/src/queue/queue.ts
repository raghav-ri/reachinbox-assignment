import { Queue } from 'bullmq';
import { redisConnection } from '../config/redis.js';
import { mockQueue } from './mockQueue.js';

export interface EmailJobPayload {
  dbJobId: string;
  recipient: string;
  subject: string;
  body: string;
  senderEmail: string;
  senderName: string;
  delayBetweenSendsSec: number;
  maxEmailsPerHour: number;
}

export let useMockQueue = false;
export let emailQueue: Queue | null = null;

// Determine if we should use mock queue from env
if (process.env.USE_MOCK_QUEUE === 'true') {
  useMockQueue = true;
  console.log('[Queue] USE_MOCK_QUEUE is true in env. Running in In-Memory Mock Queue Mode.');
} else {
  try {
    emailQueue = new Queue('EmailQueue', {
      connection: redisConnection,
      defaultJobOptions: {
        removeOnComplete: true,
        removeOnFail: false,
      },
    });

    // Handle redis errors
    emailQueue.on('error', (err) => {
      console.warn('[Queue] Redis connection error in BullMQ:', err.message);
      if (!useMockQueue) {
        useMockQueue = true;
        console.warn('[Queue] Redis is offline. Gracefully falling back to In-Memory Mock Queue Mode.');
      }
    });
  } catch (err: any) {
    console.warn('[Queue] Failed to initialize BullMQ Queue:', err.message);
    useMockQueue = true;
    console.warn('[Queue] Running in In-Memory Mock Queue Mode.');
  }
}

export async function scheduleEmailJob(
  payload: EmailJobPayload,
  scheduledAt: Date
): Promise<string> {
  if (useMockQueue || !emailQueue) {
    return mockQueue.add(payload, scheduledAt);
  }

  try {
    const delayMs = Math.max(0, scheduledAt.getTime() - Date.now());

    const job = await emailQueue.add('send-email', payload, {
      delay: delayMs,
      jobId: payload.dbJobId, // Deduplication/Idempotency key
    });

    return job.id || payload.dbJobId;
  } catch (err: any) {
    console.error('[Queue] Error adding job to BullMQ. Falling back to in-memory.', err.message);
    // Dynamic fallback if Redis crashes mid-session
    useMockQueue = true;
    return mockQueue.add(payload, scheduledAt);
  }
}

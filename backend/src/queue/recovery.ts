import prisma from '../config/db.js';
import { emailQueue, scheduleEmailJob, useMockQueue } from './queue.js';
import { mockQueue } from './mockQueue.js';

export async function recoverScheduledJobs() {
  console.log('[Recovery] Starting job recovery checks...');

  try {
    // Find all jobs that are still pending, processing, or delayed
    const unfinishedJobs = await prisma.emailJob.findMany({
      where: {
        status: {
          in: ['PENDING', 'DELAYED', 'PROCESSING'],
        },
      },
      include: {
        user: true,
      },
    });

    console.log(`[Recovery] Found ${unfinishedJobs.length} unfinished jobs in database.`);

    let recoveredCount = 0;

    for (const job of unfinishedJobs) {
      const bullJobId = job.bullJobId || job.id;
      
      // Check if job already exists in queue (conditional on mock mode)
      let existingJob = null;
      if (useMockQueue) {
        existingJob = mockQueue.getJob(bullJobId);
      } else if (emailQueue) {
        existingJob = await emailQueue.getJob(bullJobId);
      }

      if (existingJob) {
        // Job is already in Queue. It's safe!
        console.log(`[Recovery] Job ${job.id} (ID: ${bullJobId}) already exists in queue. Skipping.`);
        continue;
      }

      // Job is not in BullMQ queue. We need to recover and re-schedule it!
      console.log(`[Recovery] Job ${job.id} is missing in BullMQ. Re-scheduling now...`);

      // If status was processing, it crashed mid-run. We reset status to PENDING and retry.
      if (job.status === 'PROCESSING') {
        await prisma.emailJob.update({
          where: { id: job.id },
          data: { status: 'PENDING' },
        });
      }

      // Re-schedule the job using original scheduled time
      const delaySec = 2; // Default fallback
      const maxPerHour = parseInt(process.env.MAX_EMAILS_PER_HOUR || '20', 10);

      const newBullJobId = await scheduleEmailJob(
        {
          dbJobId: job.id,
          recipient: job.recipient,
          subject: job.subject,
          body: job.body,
          senderEmail: job.user.email,
          senderName: job.user.name,
          delayBetweenSendsSec: delaySec,
          maxEmailsPerHour: maxPerHour,
        },
        job.scheduledAt
      );

      // Update the db job with the new BullMQ Job ID
      await prisma.emailJob.update({
        where: { id: job.id },
        data: {
          bullJobId: newBullJobId,
        },
      });

      recoveredCount++;
    }

    console.log(`[Recovery] Job recovery completed. Recovered ${recoveredCount} jobs.`);
  } catch (error) {
    console.error('[Recovery] Error during job recovery:', error);
  }
}

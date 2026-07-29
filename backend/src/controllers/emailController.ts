import { Response } from 'express';
import { AuthenticatedRequest } from '../services/authMiddleware.js';
import prisma from '../config/db.js';
import { scheduleEmailJob } from '../queue/queue.js';

export async function scheduleEmails(req: AuthenticatedRequest, res: Response) {
  const { subject, body, recipients, startTime, delaySec, hourlyLimit } = req.body;
  const user = req.user;

  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  // Validations
  if (!subject || !body || !recipients || !Array.isArray(recipients) || recipients.length === 0) {
    return res.status(400).json({ error: 'Subject, body, and a non-empty list of recipients are required.' });
  }

  const startTimestamp = startTime ? new Date(startTime).getTime() : Date.now();
  if (isNaN(startTimestamp)) {
    return res.status(400).json({ error: 'Invalid start time.' });
  }

  const delay = typeof delaySec === 'number' ? delaySec : 2;
  const limit = typeof hourlyLimit === 'number' ? hourlyLimit : 20;

  console.log(`[API] Scheduling ${recipients.length} emails for user ${user.email}. Start: ${new Date(startTimestamp).toISOString()}, Stagger delay: ${delay}s, Limit/hr: ${limit}`);

  try {
    const createdJobs = [];

    // Create database records and queue them staggered
    for (let i = 0; i < recipients.length; i++) {
      const recipient = recipients[i].trim();
      if (!recipient) continue;

      // Stagger the scheduled times based on the delay setting
      const staggeredTime = new Date(startTimestamp + i * delay * 1000);

      // 1. Create PENDING job in DB
      const dbJob = await prisma.emailJob.create({
        data: {
          userId: user.id,
          recipient,
          subject,
          body,
          scheduledAt: staggeredTime,
          status: 'PENDING',
        },
      });

      // 2. Schedule delayed job in BullMQ
      const bullJobId = await scheduleEmailJob(
        {
          dbJobId: dbJob.id,
          recipient,
          subject,
          body,
          senderEmail: user.email,
          senderName: user.name,
          delayBetweenSendsSec: delay,
          maxEmailsPerHour: limit,
        },
        staggeredTime
      );

      // 3. Store the BullMQ job ID back in the DB for tracking/deduplication
      const updatedJob = await prisma.emailJob.update({
        where: { id: dbJob.id },
        data: { bullJobId },
      });

      createdJobs.push(updatedJob);
    }

    return res.status(201).json({
      message: `Successfully scheduled ${createdJobs.length} emails.`,
      jobsCount: createdJobs.length,
    });
  } catch (error: any) {
    console.error('[API] Error scheduling emails:', error);
    return res.status(500).json({ error: 'Failed to schedule emails: ' + error.message });
  }
}

export async function getScheduledEmails(req: AuthenticatedRequest, res: Response) {
  const user = req.user;
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const scheduled = await prisma.emailJob.findMany({
      where: {
        userId: user.id,
        status: {
          in: ['PENDING', 'DELAYED', 'PROCESSING'],
        },
      },
      orderBy: {
        scheduledAt: 'asc',
      },
    });

    return res.status(200).json(scheduled);
  } catch (error: any) {
    console.error('[API] Error fetching scheduled emails:', error);
    return res.status(500).json({ error: 'Failed to fetch scheduled emails' });
  }
}

export async function getSentEmails(req: AuthenticatedRequest, res: Response) {
  const user = req.user;
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const sent = await prisma.emailJob.findMany({
      where: {
        userId: user.id,
        status: {
          in: ['SENT', 'FAILED'],
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });

    return res.status(200).json(sent);
  } catch (error: any) {
    console.error('[API] Error fetching sent emails:', error);
    return res.status(500).json({ error: 'Failed to fetch sent emails' });
  }
}

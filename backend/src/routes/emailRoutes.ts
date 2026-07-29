import { Router } from 'express';
import { scheduleEmails, getScheduledEmails, getSentEmails } from '../controllers/emailController.js';
import { authMiddleware } from '../services/authMiddleware.js';

const router = Router();

// Apply auth middleware to all email routes
router.use(authMiddleware as any);

// Route: POST /api/emails/schedule
router.post('/schedule', scheduleEmails as any);

// Route: GET /api/emails/scheduled
router.get('/scheduled', getScheduledEmails as any);

// Route: GET /api/emails/sent
router.get('/sent', getSentEmails as any);

export default router;

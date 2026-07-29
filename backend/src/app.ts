import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import authRoutes from './routes/authRoutes.js';
import emailRoutes from './routes/emailRoutes.js';
import { setupWorker } from './queue/worker.js';
import { recoverScheduledJobs } from './queue/recovery.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Enable CORS for frontend requests
app.use(cors({
  origin: '*', // Customize this for production
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json());

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/emails', emailRoutes);

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date() });
});

// Start the server and initialize queue worker
app.listen(PORT, async () => {
  console.log(`===============================================`);
  console.log(`ReachInbox Scheduler backend running on port ${PORT}`);
  console.log(`===============================================`);

  // Initialize BullMQ Worker
  try {
    setupWorker();
    console.log('[Worker] Worker initialized successfully.');
  } catch (error) {
    console.error('[Worker] Failed to initialize worker:', error);
  }

  // Run Startup Recovery
  console.log('[Recovery] Initializing database and queue sync checks...');
  await recoverScheduledJobs();
});

import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import prisma from '../config/db.js';
import { verifyGoogleToken } from '../services/googleAuth.js';

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || 'local-development-secret-for-reachinbox-scheduler';

export async function googleLogin(req: Request, res: Response) {
  const { credential } = req.body;

  if (!credential) {
    return res.status(400).json({ error: 'Google credential token is required' });
  }

  try {
    // 1. Verify token
    const googleUser = await verifyGoogleToken(credential);

    // 2. Find or create user in DB
    let user = await prisma.user.findUnique({
      where: { email: googleUser.email },
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          email: googleUser.email,
          name: googleUser.name,
          avatar: googleUser.avatar,
        },
      });
      console.log(`Created new user: ${user.email}`);
    } else {
      // Update details if they changed
      user = await prisma.user.update({
        where: { email: googleUser.email },
        data: {
          name: googleUser.name,
          avatar: googleUser.avatar,
        },
      });
      console.log(`Logged in existing user: ${user.email}`);
    }

    // 3. Issue local JWT
    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name },
      JWT_SECRET,
      { expiresIn: '7d' } // Session valid for 7 days
    );

    return res.status(200).json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatar: user.avatar,
      },
    });

  } catch (error: any) {
    console.error('Google login controller error:', error);
    return res.status(401).json({ error: error.message || 'Authentication failed' });
  }
}

import { OAuth2Client } from 'google-auth-library';
import dotenv from 'dotenv';

dotenv.config();

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
let client: OAuth2Client | null = null;

if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_ID !== 'mock-client-id-for-testing') {
  client = new OAuth2Client(GOOGLE_CLIENT_ID);
}

export interface GoogleUserPayload {
  email: string;
  name: string;
  avatar: string;
}

export async function verifyGoogleToken(token: string): Promise<GoogleUserPayload> {
  // If running in development with mock tokens
  if (token.startsWith('mock-token-')) {
    const email = token.substring(11); // e.g. "mock-token-user@example.com" -> "user@example.com"
    const name = email.split('@')[0].replace('.', ' ');
    return {
      email,
      name: name.charAt(0).toUpperCase() + name.slice(1),
      avatar: `https://api.dicebear.com/7.x/adventurer/svg?seed=${email}`,
    };
  }

  if (!client) {
    throw new Error('Google OAuth client is not configured. Please set GOOGLE_CLIENT_ID in the .env file.');
  }

  try {
    const ticket = await client.verifyIdToken({
      idToken: token,
      audience: GOOGLE_CLIENT_ID,
    });
    
    const payload = ticket.getPayload();
    if (!payload || !payload.email || !payload.name) {
      throw new Error('Invalid token payload: missing email or name');
    }

    return {
      email: payload.email,
      name: payload.name,
      avatar: payload.picture || `https://api.dicebear.com/7.x/adventurer/svg?seed=${payload.email}`,
    };
  } catch (error) {
    console.error('Google token verification failed:', error);
    throw new Error('Google authentication failed: ' + (error as Error).message);
  }
}

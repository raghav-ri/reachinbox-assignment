const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

let jwtToken: string | null = localStorage.getItem('reachinbox_token');

export interface User {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
}

export interface EmailJob {
  id: string;
  recipient: string;
  subject: string;
  body: string;
  scheduledAt: string;
  sentAt: string | null;
  status: 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED' | 'DELAYED';
  errorMessage: string | null;
  createdAt: string;
}

export function setToken(token: string | null) {
  jwtToken = token;
  if (token) {
    localStorage.setItem('reachinbox_token', token);
  } else {
    localStorage.removeItem('reachinbox_token');
    localStorage.removeItem('reachinbox_user');
  }
}

export function getToken(): string | null {
  return jwtToken;
}

export function getCurrentUser(): User | null {
  const userStr = localStorage.getItem('reachinbox_user');
  if (!userStr) return null;
  try {
    return JSON.parse(userStr);
  } catch {
    return null;
  }
}

async function request(endpoint: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  
  if (jwtToken) {
    headers.set('Authorization', `Bearer ${jwtToken}`);
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || `HTTP error! Status: ${response.status}`);
  }

  return response.json();
}

export async function loginWithGoogle(credential: string): Promise<{ token: string; user: User }> {
  const data = await request('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  });
  
  setToken(data.token);
  localStorage.setItem('reachinbox_user', JSON.stringify(data.user));
  return data;
}

export async function loginWithDeveloperBypass(email: string): Promise<{ token: string; user: User }> {
  // Use a special mock-token prefix that our backend googleAuth parser handles
  const mockToken = `mock-token-${email}`;
  return loginWithGoogle(mockToken);
}

export interface SchedulePayload {
  subject: string;
  body: string;
  recipients: string[];
  startTime: string; // ISO string or datetime local value
  delaySec: number;
  hourlyLimit: number;
}

export async function scheduleEmails(payload: SchedulePayload): Promise<{ message: string; jobsCount: number }> {
  return request('/api/emails/schedule', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getScheduledEmails(): Promise<EmailJob[]> {
  return request('/api/emails/scheduled');
}

export async function getSentEmails(): Promise<EmailJob[]> {
  return request('/api/emails/sent');
}

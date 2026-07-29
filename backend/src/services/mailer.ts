import nodemailer from 'nodemailer';
import dotenv from 'dotenv';

dotenv.config();

let transporter: nodemailer.Transporter | null = null;

async function getTransporter(): Promise<nodemailer.Transporter> {
  if (transporter) {
    return transporter;
  }

  const smtpHost = process.env.SMTP_HOST || 'smtp.ethereal.email';
  const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
  let user = process.env.SMTP_USER;
  let pass = process.env.SMTP_PASS;

  // If no credentials provided, create a test account automatically via Ethereal
  if (!user || !pass) {
    console.log('No SMTP credentials in env. Generating Ethereal test account dynamically...');
    try {
      const testAccount = await nodemailer.createTestAccount();
      user = testAccount.user;
      pass = testAccount.pass;
      console.log(`Generated Ethereal Account:`);
      console.log(`- User: ${user}`);
      console.log(`- Pass: ${pass}`);
      console.log(`- Check emails at: ${testAccount.web}`);
    } catch (err) {
      console.error('Failed to create Ethereal test account:', err);
      throw err;
    }
  }

  transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: false, // true for 465, false for other ports
    auth: {
      user,
      pass,
    },
  });

  return transporter;
}

export interface SendMailOptions {
  to: string;
  subject: string;
  body: string; // Plain text or HTML
  fromName?: string;
}

export async function sendEmail(options: SendMailOptions): Promise<{ messageId: string; previewUrl: string | false }> {
  const activeTransporter = await getTransporter();
  
  // Use the authorized user as the sender email
  const fromEmail = (activeTransporter.options as any).auth?.user || 'sender@ethereal.email';
  const fromName = options.fromName || 'ReachInbox Scheduler';

  const mailOptions = {
    from: `"${fromName}" <${fromEmail}>`,
    to: options.to,
    subject: options.subject,
    text: options.body.replace(/<[^>]*>/g, ''), // strip HTML tags for plain text
    html: options.body,
  };

  const info = await activeTransporter.sendMail(mailOptions);
  const previewUrl = nodemailer.getTestMessageUrl(info);

  console.log(`Email sent successfully: ${info.messageId}`);
  if (previewUrl) {
    console.log(`Preview URL: ${previewUrl}`);
  }

  return {
    messageId: info.messageId,
    previewUrl,
  };
}

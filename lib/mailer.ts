import nodemailer from "nodemailer";
import { logger } from "@/lib/logger";

interface MailOptions {
  to: string | string[];
  subject: string;
  html: string;
}

/** Returns whether the mail was handed to the SMTP server. */
export async function sendMail({
  to,
  subject,
  html,
}: MailOptions): Promise<boolean> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM } =
    process.env;

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS) {
    return false;
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: parseInt(SMTP_PORT, 10),
    secure: parseInt(SMTP_PORT, 10) === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
    // Requests wait for this; the defaults allow several minutes.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });

  try {
    await transporter.sendMail({
      from: EMAIL_FROM || '"Zee Index" <no-reply@example.com>',
      to: Array.isArray(to) ? to.join(", ") : to,
      subject: subject,
      html: html,
    });
    return true;
  } catch (err) {
    logger.error({ err }, "Failed to send mail");
    return false;
  }
}

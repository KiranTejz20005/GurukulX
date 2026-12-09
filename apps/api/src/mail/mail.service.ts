import { Injectable, Logger } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * SMTP mail via nodemailer. `send` rejects when SMTP is not configured or the provider rejects the
 * message; it never pretends a mail was sent.
 * Env: SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_SECURE (true/false), SMTP_FROM_EMAIL, SMTP_FROM_NAME.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter?: Transporter;
  private transporterKey = '';

  private getTransport(): Transporter {
    const host = process.env.SMTP_HOST?.trim();
    if (!host) {
      const where =
        process.env.NODE_ENV === 'production' ? ' (production)' : '';
      throw new Error(
        `SMTP not configured${where}: set SMTP_HOST (and SMTP_PORT/SMTP_USER/SMTP_PASS) to send email`,
      );
    }
    const port = Number(process.env.SMTP_PORT ?? 587);
    const secure =
      (
        process.env.SMTP_SECURE ?? (port === 465 ? 'true' : 'false')
      ).toLowerCase() === 'true';
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const key = [host, port, secure, user, pass].join('|');
    if (!this.transporter || key !== this.transporterKey) {
      this.transporter = createTransport({
        host,
        port,
        secure,
        auth: user ? { user, pass } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
      this.transporterKey = key;
    }
    return this.transporter;
  }

  async send(message: MailMessage): Promise<void> {
    const transport = this.getTransport();
    const fromEmail = process.env.SMTP_FROM_EMAIL || 'noreply@gurukulx.com';
    const fromName = process.env.SMTP_FROM_NAME || 'GurukulX';
    try {
      await transport.sendMail({
        from: { name: fromName, address: fromEmail },
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    } catch (e) {
      this.logger.error(
        `Failed to send mail to ${message.to}: ${(e as Error).message}`,
      );
      throw e;
    }
  }
}

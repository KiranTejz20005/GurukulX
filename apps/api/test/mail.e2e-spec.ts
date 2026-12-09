import { MailService } from '../src/mail/mail.service';
import {
  passwordResetTemplate,
  workspaceInviteTemplate,
} from '../src/mail/templates';
import {
  describeIf,
  MAILPIT_API,
  MAILPIT_SMTP,
  portOpen,
} from './integration-env';

const up = portOpen(MAILPIT_SMTP.host, MAILPIT_SMTP.port);
const d = describeIf(
  up,
  'Mailpit SMTP tests',
  'Start it: docker run -d --name gurukulx-mailpit -p 1026:1025 -p 8026:8025 axllent/mailpit',
);

describe('mail templates', () => {
  it('HTML-escapes interpolated values', () => {
    const t = workspaceInviteTemplate({
      workspaceName: '<script>alert(1)</script>',
      role: 'A&B',
      inviteUrl: 'https://x.test/a?b=1&c="2"',
      inviterName: '<b>x</b>',
    });
    expect(t.html).not.toContain('<script>');
    expect(t.html).toContain('&lt;script&gt;');
    expect(t.html).toContain('&amp;c=&quot;2&quot;');
    const r = passwordResetTemplate({
      name: '<i>n</i>',
      resetUrl: 'https://x.test/r?t=1',
    });
    expect(r.html).not.toContain('<i>n</i>');
    expect(r.subject).toBeTruthy();
  });
});

describe('MailService config', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  it('rejects when SMTP_HOST is unset (non-production)', async () => {
    delete process.env.SMTP_HOST;
    await expect(
      new MailService().send({ to: 'a@b.c', subject: 's', text: 't' }),
    ).rejects.toThrow(/SMTP not configured/);
  });
  it('rejects loudly in production when SMTP_HOST is unset', async () => {
    delete process.env.SMTP_HOST;
    process.env.NODE_ENV = 'production';
    await expect(
      new MailService().send({ to: 'a@b.c', subject: 's', text: 't' }),
    ).rejects.toThrow(/SMTP not configured \(production\)/);
  });
});

d('MailService against real Mailpit', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('delivers a message that Mailpit receives', async () => {
    Object.assign(process.env, {
      SMTP_HOST: MAILPIT_SMTP.host,
      SMTP_PORT: String(MAILPIT_SMTP.port),
      SMTP_SECURE: 'false',
      SMTP_FROM_EMAIL: 'noreply@gurukulx.test',
      SMTP_FROM_NAME: 'GurukulX Test',
    });
    delete process.env.SMTP_USER;
    const subject = `mail-e2e ${Date.now()}`;
    const tpl = passwordResetTemplate({
      name: 'Tester',
      resetUrl: 'https://app.test/reset?token=abc',
    });
    await new MailService().send({
      to: 'rcpt@example.com',
      subject,
      text: tpl.text,
      html: tpl.html,
    });

    const res = await fetch(
      `${MAILPIT_API}/search?query=${encodeURIComponent(`subject:"${subject}"`)}`,
    );
    const body: any = await res.json();
    expect(body.messages_count).toBe(1);
    const m = body.messages[0];
    expect(m.To[0].Address).toBe('rcpt@example.com');
    expect(m.From.Address).toBe('noreply@gurukulx.test');
    const full: any = await (
      await fetch(`${MAILPIT_API}/message/${m.ID}`)
    ).json();
    expect(full.Text).toContain('https://app.test/reset?token=abc');
    expect(full.HTML).toContain('Reset password');
  });

  it('rejects when pointing at a closed port', async () => {
    Object.assign(process.env, {
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: '1',
      SMTP_SECURE: 'false',
    });
    await expect(
      new MailService().send({ to: 'x@example.com', subject: 's', text: 't' }),
    ).rejects.toThrow();
  });
});

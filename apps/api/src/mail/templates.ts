export interface MailTemplate {
  subject: string;
  text: string;
  html: string;
}

export const escapeHtml = (v: string): string =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

function layout(
  title: string,
  bodyHtml: string,
  ctaUrl: string,
  ctaLabel: string,
): string {
  const url = escapeHtml(ctaUrl);
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#111;max-width:560px;margin:auto">
<h2>${escapeHtml(title)}</h2>
${bodyHtml}
<p><a href="${url}" style="display:inline-block;padding:10px 18px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:6px">${escapeHtml(ctaLabel)}</a></p>
<p style="color:#555;font-size:12px">If the button does not work, copy this link: ${url}</p>
</body></html>`;
}

export function passwordResetTemplate(p: {
  name?: string;
  resetUrl: string;
  expiresInMinutes?: number;
}): MailTemplate {
  const mins = p.expiresInMinutes ?? 60;
  const hello = p.name ? `Hi ${p.name},` : 'Hi,';
  return {
    subject: 'Reset your GurukulX password',
    text: `${hello}\n\nWe received a request to reset your password. Open this link within ${mins} minutes:\n${p.resetUrl}\n\nIf you did not request this, ignore this email.`,
    html: layout(
      'Reset your password',
      `<p>${escapeHtml(hello)}</p><p>We received a request to reset your password. This link expires in ${mins} minutes. If you did not request it, ignore this email.</p>`,
      p.resetUrl,
      'Reset password',
    ),
  };
}

export function workspaceInviteTemplate(p: {
  inviterName?: string;
  workspaceName: string;
  role: string;
  inviteUrl: string;
}): MailTemplate {
  const who = p.inviterName
    ? `${p.inviterName} invited you`
    : 'You have been invited';
  return {
    subject: `You're invited to join ${p.workspaceName} on GurukulX`,
    text: `${who} to join the workspace "${p.workspaceName}" as ${p.role}.\n\nAccept the invite: ${p.inviteUrl}`,
    html: layout(
      `Join ${p.workspaceName}`,
      `<p>${escapeHtml(who)} to join the workspace <strong>${escapeHtml(p.workspaceName)}</strong> as <strong>${escapeHtml(p.role)}</strong>.</p>`,
      p.inviteUrl,
      'Accept invite',
    ),
  };
}

export function verifyEmailTemplate(p: {
  name?: string | null;
  verifyUrl: string;
}): MailTemplate {
  const hello = p.name ? `Hi ${p.name},` : 'Hi,';
  return {
    subject: 'Confirm your email address for GurukulX',
    text: `${hello}\n\nPlease confirm that this is your email address. The link is valid for 24 hours:\n${p.verifyUrl}\n\nIf you did not create a GurukulX account, ignore this email.`,
    html: layout(
      'Confirm your email address',
      `<p>${escapeHtml(hello)}</p><p>Please confirm that this is your email address. The link is valid for 24 hours. If you did not create a GurukulX account, ignore this email.</p>`,
      p.verifyUrl,
      'Confirm email',
    ),
  };
}

export function learnerUpdateTemplate(p: {
  name?: string | null;
  workspaceName: string;
  title: string;
  message: string;
  url: string;
  cta: string;
  settingsUrl: string;
}): MailTemplate {
  const hello = p.name ? `Hi ${p.name},` : 'Hi,';
  return {
    subject: `${p.title} - ${p.workspaceName}`.replace(/[\r\n]+/g, ' '),
    text: `${hello}\n\n${p.message}\n\n${p.cta}: ${p.url}\n\nYou can turn these emails off in your account settings: ${p.settingsUrl}`,
    html: layout(
      p.title,
      `<p>${escapeHtml(hello)}</p><p>${escapeHtml(p.message)}</p><p style="color:#555;font-size:12px">You can turn these emails off in <a href="${escapeHtml(p.settingsUrl)}">your account settings</a>.</p>`,
      p.url,
      p.cta,
    ),
  };
}

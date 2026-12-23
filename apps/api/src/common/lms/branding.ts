/** Workspace branding is stored as a JSON string; anything unreadable counts as "no branding". */
export function parseBranding(
  raw: string | null,
): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

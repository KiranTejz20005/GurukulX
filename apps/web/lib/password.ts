/** Mirrors the API's PASSWORD_RE: 8-128 chars, one uppercase, one number. */
export const PASSWORD_RULES = [
  { id: 'length', label: 'At least 8 characters', test: (p: string) => p.length >= 8 && p.length <= 128 },
  { id: 'upper', label: 'One uppercase letter', test: (p: string) => /[A-Z]/.test(p) },
  { id: 'number', label: 'One number', test: (p: string) => /[0-9]/.test(p) },
] as const

export function passwordValid(p: string): boolean {
  return PASSWORD_RULES.every((r) => r.test(p))
}

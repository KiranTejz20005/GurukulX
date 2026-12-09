/**
 * Pure compliance rules (no I/O) so they can be unit tested.
 *
 *  - A learner completes a course at `completedAt`; the certification is valid until
 *    `validUntil = completedAt + validityMonths` (calendar months, end-of-month clamped). A course with no
 *    validity (null/0) never expires.
 *  - compliant        : completed and now <= validUntil - EXPIRING_SOON_DAYS (or never expires)
 *  - expiring_soon    : completed, validUntil - EXPIRING_SOON_DAYS < now <= validUntil
 *  - in_grace_period  : validUntil < now <= validUntil + gracePeriodDays
 *  - non_compliant    : now > validUntil + gracePeriodDays
 *  - in_progress      : not completed, learner has started
 *  - not_started      : not completed, not started
 *  - waived           : explicitly waived by an admin/instructor (sticky; overrides everything)
 */
export type ComplianceStatus =
  | 'compliant'
  | 'expiring_soon'
  | 'in_grace_period'
  | 'non_compliant'
  | 'in_progress'
  | 'not_started'
  | 'waived';

export type ComplianceCount = ComplianceStatus | 'no_record';

export const EXPIRING_SOON_DAYS = 30;
export const DEFAULT_VALIDITY_MONTHS = 12;
export const DEFAULT_GRACE_DAYS = 14;
const DAY = 86_400_000;

export function addMonthsUtc(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

export function computeValidUntil(
  completedAt: Date,
  validityMonths: number | null | undefined,
): Date | null {
  if (!validityMonths || validityMonths <= 0) return null;
  return addMonthsUtc(completedAt, validityMonths);
}

export interface StatusInput {
  waived?: boolean;
  completedAt?: Date | null;
  validUntil?: Date | null;
  gracePeriodDays?: number | null;
  started?: boolean;
  now?: Date;
}

export function computeComplianceStatus(i: StatusInput): ComplianceStatus {
  if (i.waived) return 'waived';
  if (!i.completedAt) return i.started ? 'in_progress' : 'not_started';
  if (!i.validUntil) return 'compliant';
  const now = (i.now ?? new Date()).getTime();
  const until = i.validUntil.getTime();
  const grace = (i.gracePeriodDays ?? DEFAULT_GRACE_DAYS) * DAY;
  if (now <= until - EXPIRING_SOON_DAYS * DAY) return 'compliant';
  if (now <= until) return 'expiring_soon';
  if (now <= until + grace) return 'in_grace_period';
  return 'non_compliant';
}

/** complianceRate = (compliant + waived) / total learners, as a percentage with one decimal (0 when empty). */
export function complianceRate(
  counts: Partial<Record<ComplianceStatus, number>>,
  total: number,
): number {
  if (total <= 0) return 0;
  return Number(
    ((((counts.compliant ?? 0) + (counts.waived ?? 0)) / total) * 100).toFixed(
      1,
    ),
  );
}

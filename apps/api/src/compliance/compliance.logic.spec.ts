import {
  addMonthsUtc,
  complianceRate,
  computeComplianceStatus,
  computeValidUntil,
  EXPIRING_SOON_DAYS,
} from './compliance.logic';

const utc = (y: number, m: number, d: number) =>
  new Date(Date.UTC(y, m - 1, d));
const DAY = 86_400_000;

describe('addMonthsUtc', () => {
  it('adds calendar months', () => {
    expect(addMonthsUtc(utc(2026, 1, 15), 12)).toEqual(utc(2027, 1, 15));
  });

  it('clamps to the end of a shorter month', () => {
    expect(addMonthsUtc(utc(2026, 1, 31), 1)).toEqual(utc(2026, 2, 28));
    expect(addMonthsUtc(utc(2027, 12, 31), 2)).toEqual(utc(2028, 2, 29));
  });

  it('does not mutate its input', () => {
    const input = utc(2026, 5, 10);
    addMonthsUtc(input, 3);
    expect(input).toEqual(utc(2026, 5, 10));
  });
});

describe('computeValidUntil', () => {
  it.each([null, undefined, 0, -3])('never expires for validity %p', (v) => {
    expect(computeValidUntil(utc(2026, 1, 1), v)).toBeNull();
  });

  it('adds the validity window to the completion date', () => {
    expect(computeValidUntil(utc(2026, 3, 31), 6)).toEqual(utc(2026, 9, 30));
  });
});

describe('computeComplianceStatus', () => {
  const completedAt = utc(2026, 1, 1);
  const validUntil = utc(2026, 7, 1);
  const base = { completedAt, validUntil, gracePeriodDays: 14 };

  it('waived overrides every other state', () => {
    expect(computeComplianceStatus({ waived: true })).toBe('waived');
    expect(
      computeComplianceStatus({ ...base, waived: true, now: utc(2030, 1, 1) }),
    ).toBe('waived');
  });

  it('is not_started or in_progress when the course is not completed', () => {
    expect(computeComplianceStatus({ started: false })).toBe('not_started');
    expect(computeComplianceStatus({ started: true })).toBe('in_progress');
  });

  it('is compliant forever when the certification never expires', () => {
    expect(
      computeComplianceStatus({
        completedAt,
        validUntil: null,
        now: utc(2099, 1, 1),
      }),
    ).toBe('compliant');
  });

  it('is compliant until the expiring-soon window opens (boundary inclusive)', () => {
    const edge = new Date(validUntil.getTime() - EXPIRING_SOON_DAYS * DAY);
    expect(computeComplianceStatus({ ...base, now: edge })).toBe('compliant');
    expect(
      computeComplianceStatus({ ...base, now: new Date(edge.getTime() + 1) }),
    ).toBe('expiring_soon');
  });

  it('is expiring_soon up to and including validUntil', () => {
    expect(computeComplianceStatus({ ...base, now: validUntil })).toBe(
      'expiring_soon',
    );
  });

  it('is in_grace_period after expiry until the grace period ends', () => {
    const graceEnd = new Date(validUntil.getTime() + 14 * DAY);
    expect(
      computeComplianceStatus({
        ...base,
        now: new Date(validUntil.getTime() + 1),
      }),
    ).toBe('in_grace_period');
    expect(computeComplianceStatus({ ...base, now: graceEnd })).toBe(
      'in_grace_period',
    );
  });

  it('is non_compliant once the grace period has passed', () => {
    const after = new Date(validUntil.getTime() + 14 * DAY + 1);
    expect(computeComplianceStatus({ ...base, now: after })).toBe(
      'non_compliant',
    );
  });

  it('uses the default 14-day grace when none is configured', () => {
    const justInside = new Date(validUntil.getTime() + 14 * DAY);
    expect(
      computeComplianceStatus({
        completedAt,
        validUntil,
        gracePeriodDays: null,
        now: justInside,
      }),
    ).toBe('in_grace_period');
  });

  it('honours a zero-day grace period', () => {
    expect(
      computeComplianceStatus({
        completedAt,
        validUntil,
        gracePeriodDays: 0,
        now: new Date(validUntil.getTime() + 1),
      }),
    ).toBe('non_compliant');
  });
});

describe('complianceRate', () => {
  it('is 0 for an empty or negative population', () => {
    expect(complianceRate({}, 0)).toBe(0);
    expect(complianceRate({ compliant: 5 }, -1)).toBe(0);
  });

  it('counts compliant and waived learners, rounded to one decimal', () => {
    expect(complianceRate({ compliant: 1, waived: 1 }, 3)).toBe(66.7);
    expect(complianceRate({ compliant: 4 }, 4)).toBe(100);
  });

  it('ignores other statuses', () => {
    expect(complianceRate({ non_compliant: 3, in_progress: 2 }, 5)).toBe(0);
  });
});

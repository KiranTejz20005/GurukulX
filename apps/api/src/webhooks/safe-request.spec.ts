import { isPublicAddress, webhookUrlProblem } from './safe-request';

describe('webhook targets', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.31.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::ffff:127.0.0.1',
    'fe80::1',
    'fd00::1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    'not-an-ip',
  ])('%s is not public', (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(['8.8.8.8', '172.32.0.1', '2606:4700:4700::1111'])(
    '%s is public',
    (ip) => expect(isPublicAddress(ip)).toBe(true),
  );

  it.each([
    'http://example.com/x',
    'https://localhost/x',
    'https://127.0.0.1/x',
    'https://2130706433/x', // decimal form of 127.0.0.1
    'https://[::1]/x',
    'https://db/x',
    'https://metadata.google.internal/x',
    'https://user:pw@example.com/x',
    'ftp://example.com',
    'nonsense',
  ])('refuses %s', (u) => expect(webhookUrlProblem(u, false)).not.toBeNull());

  it('accepts a public https URL', () =>
    expect(
      webhookUrlProblem('https://example.com/hooks?a=1', false),
    ).toBeNull());
});

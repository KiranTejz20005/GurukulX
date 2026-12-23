import { requiredScope, scopesAllow } from './scopes';

describe('API key scopes', () => {
  it('maps routes to resources', () => {
    expect(requiredScope('GET', '/courses/x/modules')).toBe('courses:read');
    expect(requiredScope('POST', '/modules/x/lessons')).toBe('courses:write');
    expect(requiredScope('POST', '/courses/x/enroll')).toBe(
      'enrollments:write',
    );
    expect(requiredScope('GET', '/stats/overview')).toBe('analytics:read');
  });

  it('write includes read, but not the other way round', () => {
    expect(scopesAllow(['courses:write'], 'GET', '/courses')).toBe(true);
    expect(scopesAllow(['courses:read'], 'DELETE', '/courses/x')).toBe(false);
    expect(scopesAllow(['courses:write'], 'GET', '/media')).toBe(false);
  });

  it('a key without scopes keeps its previous access', () => {
    expect(scopesAllow([], 'POST', '/courses')).toBe(true);
  });

  it('a scoped key is refused on routes no scope covers', () => {
    expect(scopesAllow(['courses:read'], 'GET', '/something-new')).toBe(false);
    expect(scopesAllow(['courses:read'], 'GET', '/auth/me')).toBe(true);
  });
});

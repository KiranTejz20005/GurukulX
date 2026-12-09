import type { AuthUser } from '../../auth/auth.types';

export const isStaff = (u: Pick<AuthUser, 'role'>) =>
  u.role === 'ADMIN' || u.role === 'INSTRUCTOR';

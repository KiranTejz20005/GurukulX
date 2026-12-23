export type Role = 'ADMIN' | 'INSTRUCTOR' | 'STUDENT'

export interface WorkspaceMembership {
  workspaceId: string
  name: string
  slug: string
  role: Role
}

export interface SessionUser {
  id: string
  email: string
  name: string | null
  emailVerified?: boolean
  [key: string]: unknown
}

/** Response of /auth/login, /auth/signup, /auth/refresh, /auth/switch-workspace, /auth/accept-invite. */
export interface TokenResponse {
  accessToken: string
  expiresIn: number
  user: SessionUser
  workspaceId: string
  role: Role
  workspaces: WorkspaceMembership[]
}

export interface Session {
  user: SessionUser
  workspaceId: string
  role: Role
  workspaces: WorkspaceMembership[]
}

export const STAFF_ROLES: Role[] = ['ADMIN', 'INSTRUCTOR']

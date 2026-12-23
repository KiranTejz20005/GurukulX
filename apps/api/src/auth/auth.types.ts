export type RoleName = 'ADMIN' | 'INSTRUCTOR' | 'STUDENT';

/** Principal attached to every authenticated request as `request.user`. */
export interface AuthUser {
  id: string;
  workspaceId: string;
  role: RoleName;
  /** present when authenticated through a workspace API key */
  apiKeyId?: string;
  scopes?: string[];
  /** the signed-in session (refresh token family) this access token belongs to */
  sessionId?: string;
}

export interface JwtPayload {
  sub: string;
  wid: string;
  /** absent from tokens issued before sessions were tracked */
  sid?: string;
}

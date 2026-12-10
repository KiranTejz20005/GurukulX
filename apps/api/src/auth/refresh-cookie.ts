import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
  UnauthorizedException,
} from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { map, Observable } from 'rxjs';
import { corsOrigins, webUrl } from '../config/env';

export const REFRESH_COOKIE = 'gx_rt';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: webUrl().startsWith('https:'),
  path: '/',
});

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, cookieOptions());
}

function readCookie(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === REFRESH_COOKIE) return value.join('=') || undefined;
  }
  return undefined;
}

/**
 * The refresh token a request presents: the body (non-browser clients) or the cookie. A cookie is
 * sent automatically by the browser, so it is only honoured from an allowed origin (CSRF).
 */
export function presentedRefreshToken(req: Request, fromBody?: string): string {
  if (fromBody) return fromBody;
  const fromCookie = readCookie(req);
  if (!fromCookie) throw new UnauthorizedException('Invalid refresh token');
  if (!corsOrigins().includes(req.headers.origin ?? ''))
    throw new ForbiddenException('Origin not allowed');
  return fromCookie;
}

/**
 * Browsers always send `Origin` on these requests and scripts cannot remove it. For them the refresh
 * token travels only in an httpOnly cookie, so injected script can never read it.
 */
@Injectable()
export class RefreshCookieInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    return next.handle().pipe(
      map((body: unknown) => {
        if (!req.headers.origin || !hasRefreshToken(body)) return body;
        const { refreshToken, ...rest } = body;
        res.cookie(REFRESH_COOKIE, refreshToken, {
          ...cookieOptions(),
          maxAge: MAX_AGE_MS,
        });
        return rest;
      }),
    );
  }
}

function hasRefreshToken(body: unknown): body is { refreshToken: string } {
  return (
    !!body &&
    typeof body === 'object' &&
    typeof (body as { refreshToken?: unknown }).refreshToken === 'string'
  );
}

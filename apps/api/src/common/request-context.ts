import { BadRequestException, Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'crypto';

export type RequestWithId = Request & { id?: string };

const logger = new Logger('HTTP');

/**
 * Gives every request an id (reusing a sane one from the proxy), returns it as `x-request-id`, and logs
 * one line per request. Query strings are not logged because they can carry tokens.
 */
export function requestContext(
  req: RequestWithId,
  res: Response,
  next: NextFunction,
) {
  const given = req.headers['x-request-id'];
  req.id =
    typeof given === 'string' && /^[\w-]{8,64}$/.test(given)
      ? given
      : randomUUID();
  res.setHeader('x-request-id', req.id);
  if (process.env.NODE_ENV !== 'test') {
    const start = process.hrtime.bigint();
    const path = req.originalUrl.split('?')[0];
    res.on('finish', () => {
      if (path.startsWith('/health')) return;
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      logger.log(
        `${req.method} ${path} ${res.statusCode} ${ms.toFixed(0)}ms id=${req.id}`,
      );
    });
  }
  next();
}

const hasNul = (v: unknown, depth = 0): boolean => {
  if (typeof v === 'string') return v.includes('\u0000');
  if (!v || typeof v !== 'object' || depth > 20) return false;
  return Object.entries(v).some(
    ([k, x]) => k.includes('\u0000') || hasNul(x, depth + 1),
  );
};

/** PostgreSQL text cannot hold NUL characters; refuse them up front instead of failing inside a query. */
export function rejectNulCharacters(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  if (/%00/.test(req.originalUrl) || hasNul(req.body))
    throw new BadRequestException('Text must not contain NUL characters');
  next();
}

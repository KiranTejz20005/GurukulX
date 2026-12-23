import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { Prisma } from '@prisma/client';
import type { RequestWithId } from '../request-context';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('GlobalExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithId>();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      message =
        typeof r === 'string'
          ? r
          : ((r as { message?: string | string[] }).message ??
            exception.message);
    } else {
      const code = (exception as { code?: string })?.code;
      if (code === 'P2002') {
        status = HttpStatus.CONFLICT;
        message = 'Resource already exists';
      } else if (code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        message = 'Resource not found';
      } else if (code === 'P2003') {
        status = HttpStatus.CONFLICT;
        message = 'Operation conflicts with related data';
      } else if (code === 'P2034') {
        status = HttpStatus.CONFLICT;
        message = 'Concurrent change, please retry';
      } else if (
        code === 'P2024' ||
        (code === 'P2028' &&
          (exception as Error).message.includes('Unable to start'))
      ) {
        // No connection became free in time, so nothing was done and the client may try again.
        status = HttpStatus.SERVICE_UNAVAILABLE;
        message = 'The server is busy. Please try again.';
        response.setHeader('Retry-After', '5');
      } else if (
        code === 'P2000' ||
        code === 'P2011' ||
        code === 'P2020' ||
        exception instanceof Prisma.PrismaClientValidationError
      ) {
        // A value the DTO let through but the column cannot hold, e.g. `null` for a required field.
        status = HttpStatus.BAD_REQUEST;
        message = 'One or more fields have an invalid value';
        this.logger.warn(
          `${request.method} ${request.url.split('?')[0]} rejected by the database client id=${request.id}`,
          exception instanceof Error ? exception.stack : undefined,
        );
      } else {
        // Errors raised by Express middleware (malformed JSON, body too large) carry their own 4xx status.
        const http = (exception as { status?: unknown })?.status;
        if (typeof http === 'number' && http >= 400 && http < 500) {
          status = http;
          message =
            http === 413
              ? 'Request body is too large'
              : 'The request could not be read';
        }
      }
    }

    if (status >= 500) {
      this.logger.error(
        `${request.method} ${request.url.split('?')[0]} id=${request.id}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    response.status(status).json({
      statusCode: status,
      message,
      timestamp: new Date().toISOString(),
      path: request.url,
      requestId: request.id,
    });
  }
}

import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { corsOrigins } from './config/env';
import { rejectNulCharacters, requestContext } from './common/request-context';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter';

/** Shared by main.ts and the e2e tests so tests exercise the real HTTP configuration. */
export function configureApp(app: INestApplication) {
  app.use(requestContext);
  app.use(helmet());
  app.enableCors({
    origin: corsOrigins(),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['X-Total-Count', 'X-Request-Id'],
  });
  // Lesson bodies may be up to 200,000 characters, which exceeds Express' 100 kB default.
  const { useBodyParser } = app as NestExpressApplication;
  if (typeof useBodyParser === 'function') {
    (app as NestExpressApplication).useBodyParser('json', { limit: '2mb' });
  }
  app.use(rejectNulCharacters);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new GlobalExceptionFilter());
}

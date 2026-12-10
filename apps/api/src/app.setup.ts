import { INestApplication, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { corsOrigins } from './config/env';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter';

/** Shared by main.ts and the e2e tests so tests exercise the real HTTP configuration. */
export function configureApp(app: INestApplication) {
  app.use(helmet());
  app.enableCors({
    origin: corsOrigins(),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new GlobalExceptionFilter());
}

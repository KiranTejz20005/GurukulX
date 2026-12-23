import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { checkEnv } from './config/env';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const { errors, warnings } = checkEnv();
  for (const w of warnings) logger.warn(w);
  if (errors.length) {
    for (const e of errors) logger.error(e);
    throw new Error(
      `Invalid configuration (${errors.length} problem(s), see above)`,
    );
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set('trust proxy', 1);
  configureApp(app);
  app.enableShutdownHooks();
  const port = process.env.PORT ?? 3005;
  await app.listen(port, '0.0.0.0');
  logger.log(`GurukulX API listening on :${port}`);
}
bootstrap().catch((e: Error) => {
  new Logger('Bootstrap').error(e.message);
  process.exit(1);
});

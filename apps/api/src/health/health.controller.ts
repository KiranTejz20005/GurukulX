import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/decorators';

@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);
  constructor(private readonly prisma: PrismaService) {}

  /** The process is up. Use as a liveness probe: a database outage must not restart the API. */
  @Get('live')
  live() {
    return { status: 'ok', uptimeSeconds: Math.floor(process.uptime()) };
  }

  /** The API can serve traffic. Answers 503 while the database is unreachable. */
  @Get(['', 'ready'])
  async ready() {
    let connected = true;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (e) {
      connected = false;
      this.logger.error(`Database check failed: ${(e as Error).message}`);
    }
    const body = {
      status: connected ? 'ok' : 'degraded',
      database: connected ? 'connected' : 'error',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
    if (!connected)
      throw new HttpException(
        { ...body, message: 'Database unavailable' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    return body;
  }
}

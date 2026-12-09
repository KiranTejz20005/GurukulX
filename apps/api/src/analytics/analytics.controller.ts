import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public, Roles, WorkspaceId } from '../auth/decorators';
import { AnalyticsService, trustedCountry } from './analytics.service';
import { IngestEventBatchDto } from './dto/ingest-event.dto';
import { DaysQueryDto, FunnelQueryDto } from './dto/range-query.dto';

const TRACK_LIMIT = process.env.NODE_ENV === 'test' ? 10_000 : 60;

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /** Public (anonymous allowed). If a valid token is sent it is used to attribute auth-only events. */
  @Public()
  @Post('track')
  @HttpCode(200)
  @Throttle({ default: { limit: TRACK_LIMIT, ttl: 60_000 } })
  track(
    @Body() dto: IngestEventBatchDto,
    @Req()
    req: { user?: import('../auth/auth.types').AuthUser; ip?: string },
    @Headers('cf-ipcountry') cf?: string,
    @Headers('user-agent') ua?: string,
  ) {
    return this.analytics.trackEvents(dto, {
      country: trustedCountry(cf),
      userAgent: ua,
      ip: req.ip,
      user: req.user,
    });
  }

  @Get('landing-stats')
  @Roles('INSTRUCTOR')
  landing(@WorkspaceId() ws: string, @Query() q: DaysQueryDto) {
    return this.analytics.getLandingStats(ws, q.days);
  }

  @Get('course-funnel')
  @Roles('INSTRUCTOR')
  funnel(@WorkspaceId() ws: string, @Query() q: FunnelQueryDto) {
    return this.analytics.getCourseFunnel(ws, q.days, q.courseId);
  }

  @Get('country-breakdown')
  @Roles('INSTRUCTOR')
  countries(@WorkspaceId() ws: string, @Query() q: DaysQueryDto) {
    return this.analytics.getCountryBreakdown(ws, q.days, q.limit);
  }

  @Get('top-courses')
  @Roles('INSTRUCTOR')
  top(@WorkspaceId() ws: string, @Query() q: DaysQueryDto) {
    return this.analytics.getTopCourses(ws, q.days, q.limit);
  }

  @Get('popular-types')
  @Roles('INSTRUCTOR')
  types(@WorkspaceId() ws: string) {
    return this.analytics.getPopularTypes(ws);
  }
}

import { Controller, Get } from '@nestjs/common';
import { Roles, WorkspaceId } from '../auth/decorators';
import { StatsService } from './stats.service';

@Controller('stats')
@Roles('INSTRUCTOR')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get('analytics') analytics(@WorkspaceId() ws: string) {
    return this.stats.getAnalytics(ws);
  }

  @Get('compliance') compliance(@WorkspaceId() ws: string) {
    return this.stats.getCompliance(ws);
  }
}

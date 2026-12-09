import { Controller, Get } from '@nestjs/common';
import { Roles, WorkspaceId } from '../auth/decorators';
import { DashService } from './dash.service';

@Controller('dash')
@Roles('INSTRUCTOR')
export class DashController {
  constructor(private readonly dash: DashService) {}

  @Get('stats') stats(@WorkspaceId() ws: string) {
    return this.dash.getStats(ws);
  }

  @Get('recent-certifications') recentCertifications(
    @WorkspaceId() ws: string,
  ) {
    return this.dash.getRecentCertifications(ws);
  }

  @Get('login-activity') loginActivity(@WorkspaceId() ws: string) {
    return this.dash.getLoginActivity(ws);
  }
}

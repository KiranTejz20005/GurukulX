import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { CurrentUser, Roles, WorkspaceId } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { ComplianceService } from './compliance.service';
import {
  ComplianceTargetDto,
  CreateComplianceCourseDto,
  LearnersQueryDto,
} from './dto/compliance.dto';

@Controller('compliance')
@Roles('INSTRUCTOR')
export class ComplianceController {
  constructor(private readonly compliance: ComplianceService) {}

  @Get('overview') overview(@WorkspaceId() ws: string) {
    return this.compliance.getOverview(ws);
  }

  @Get('courses') courses(@WorkspaceId() ws: string) {
    return this.compliance.getCourses(ws);
  }

  @Get('learners') learners(
    @WorkspaceId() ws: string,
    @Query() q: LearnersQueryDto,
  ) {
    return this.compliance.getLearners(ws, q);
  }

  @Post('create-course')
  createCourse(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateComplianceCourseDto,
  ) {
    return this.compliance.createComplianceCourse(
      user.workspaceId,
      user.id,
      dto,
    );
  }

  @Post('waive')
  @HttpCode(200)
  waive(@WorkspaceId() ws: string, @Body() dto: ComplianceTargetDto) {
    return this.compliance.waiveCompliance(ws, dto.courseId, dto.userId);
  }

  @Post('reset')
  @HttpCode(200)
  reset(@WorkspaceId() ws: string, @Body() dto: ComplianceTargetDto) {
    return this.compliance.resetCompliance(ws, dto.courseId, dto.userId);
  }
}

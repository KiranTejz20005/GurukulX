import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { EnrollmentsService } from './enrollments.service';
import {
  BulkEnrollDto,
  CatalogQueryDto,
  CompleteLessonDto,
  GradeSubmissionDto,
  SubmissionsQueryDto,
  SubmitAssignmentDto,
  SubmitQuizDto,
} from './dto/enrollments.dto';
import { PageQueryDto } from '../common/lms/page';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';

/** Learner experience. Identity always comes from the token. */
@Controller()
export class EnrollmentsController {
  constructor(private readonly svc: EnrollmentsService) {}

  @Get('enrollments/catalog')
  catalog(@CurrentUser() user: AuthUser, @Query() q: CatalogQueryDto) {
    return this.svc.catalog(user, q);
  }

  /** Idempotent: 200 with `created: false` when already enrolled. */
  @Post('courses/:courseId/enroll')
  @HttpCode(200)
  enroll(@CurrentUser() user: AuthUser, @Param('courseId') courseId: string) {
    return this.svc.enroll(user, courseId);
  }

  @Get('enrollments/me')
  mine(@CurrentUser() user: AuthUser, @Query() q: PageQueryDto) {
    return this.svc.mine(user, q);
  }

  @Get('enrollments/me/:courseId')
  detail(@CurrentUser() user: AuthUser, @Param('courseId') courseId: string) {
    return this.svc.detail(user, courseId);
  }

  @Get('enrollments/courses/:courseId/resume')
  resume(@CurrentUser() user: AuthUser, @Param('courseId') courseId: string) {
    return this.svc.resume(user, courseId);
  }

  @Get('enrollments/courses/:courseId/roster')
  @Roles('INSTRUCTOR')
  roster(
    @CurrentUser() user: AuthUser,
    @Param('courseId') courseId: string,
    @Query() q: PageQueryDto,
  ) {
    return this.svc.roster(user, courseId, q);
  }

  @Post('enrollments/courses/:courseId/bulk')
  @Roles('INSTRUCTOR')
  @HttpCode(200)
  enrollMany(
    @CurrentUser() user: AuthUser,
    @Param('courseId') courseId: string,
    @Body() dto: BulkEnrollDto,
  ) {
    return this.svc.enrollMany(user, courseId, dto);
  }

  @Delete('enrollments/courses/:courseId/roster/:userId')
  @Roles('INSTRUCTOR')
  unenroll(
    @CurrentUser() user: AuthUser,
    @Param('courseId') courseId: string,
    @Param('userId') userId: string,
  ) {
    return this.svc.unenroll(user, courseId, userId);
  }

  @Get('enrollments/lessons/:lessonId')
  lesson(@CurrentUser() user: AuthUser, @Param('lessonId') lessonId: string) {
    return this.svc.lesson(user, lessonId);
  }

  @Post('enrollments/lessons/:lessonId/complete')
  @HttpCode(200)
  complete(
    @CurrentUser() user: AuthUser,
    @Param('lessonId') lessonId: string,
    @Body() dto: CompleteLessonDto,
  ) {
    return this.svc.complete(user, lessonId, dto.completed ?? true);
  }

  @Post('enrollments/lessons/:lessonId/quiz/submit')
  @HttpCode(200)
  submitQuiz(
    @CurrentUser() user: AuthUser,
    @Param('lessonId') lessonId: string,
    @Body() dto: SubmitQuizDto,
  ) {
    return this.svc.submitQuiz(user, lessonId, dto.answers);
  }

  @Post('enrollments/lessons/:lessonId/assignment/submit')
  submitAssignment(
    @CurrentUser() user: AuthUser,
    @Param('lessonId') lessonId: string,
    @Body() dto: SubmitAssignmentDto,
  ) {
    return this.svc.submitAssignment(user, lessonId, dto.content);
  }

  @Get('enrollments/submissions')
  @Roles('INSTRUCTOR')
  allSubmissions(
    @CurrentUser() user: AuthUser,
    @Query() q: SubmissionsQueryDto,
  ) {
    return this.svc.submissions(user, q);
  }

  @Get('enrollments/assignments/:assignmentId/submissions')
  @Roles('INSTRUCTOR')
  submissions(
    @CurrentUser() user: AuthUser,
    @Param('assignmentId') assignmentId: string,
    @Query() q: PageQueryDto,
  ) {
    return this.svc.listSubmissions(user, assignmentId, q);
  }

  @Patch('enrollments/submissions/:id/grade')
  @Roles('INSTRUCTOR')
  grade(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: GradeSubmissionDto,
  ) {
    return this.svc.grade(user, id, dto);
  }

  @Get('enrollments/certificates/me')
  myCertificates(@CurrentUser() user: AuthUser, @Query() q: PageQueryDto) {
    return this.svc.myCertificates(user, q);
  }

  @Get('enrollments/certificates/:idOrNumber')
  certificate(
    @CurrentUser() user: AuthUser,
    @Param('idOrNumber') idOrNumber: string,
  ) {
    return this.svc.certificate(user, idOrNumber);
  }

  /** Claim the certificate of a completed course (idempotent; normally issued automatically). */
  @Post('enrollments/courses/:courseId/certificate')
  @HttpCode(200)
  claimCertificate(
    @CurrentUser() user: AuthUser,
    @Param('courseId') courseId: string,
  ) {
    return this.svc.claimCertificate(user, courseId);
  }
}

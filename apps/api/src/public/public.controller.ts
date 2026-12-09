import { Controller, Get, Param, Query } from '@nestjs/common';
import { Public } from '../auth/decorators';
import { PublicService } from './public.service';
import { CatalogQueryDto } from '../enrollments/dto/enrollments.dto';

/** Unauthenticated, read-only. Never exposes members, emails, drafts or other tenants' data. */
@Public()
@Controller('public')
export class PublicController {
  constructor(private readonly svc: PublicService) {}

  @Get('workspaces/:slug')
  workspace(@Param('slug') slug: string) {
    return this.svc.workspace(slug);
  }

  @Get('workspaces/:slug/courses')
  courses(@Param('slug') slug: string, @Query() q: CatalogQueryDto) {
    return this.svc.courses(slug, q);
  }

  /** `:course` is a course id or slug. */
  @Get('workspaces/:slug/courses/:course')
  course(@Param('slug') slug: string, @Param('course') course: string) {
    return this.svc.course(slug, course);
  }

  /** Certificate verification by its (unguessable) number. */
  @Get('certificates/:number')
  certificate(@Param('number') number: string) {
    return this.svc.certificate(number);
  }
}

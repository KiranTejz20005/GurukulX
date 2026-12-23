import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ProgramsService } from './programs.service';
import { CreateProgramDto } from './dto/create-program.dto';
import {
  AddProgramCourseDto,
  SetProgramCoursesDto,
  UpdateProgramDto,
} from './dto/update-program.dto';
import { PageQueryDto } from '../common/lms/page';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';

@Controller('programs')
export class ProgramsController {
  constructor(private readonly programs: ProgramsService) {}

  @Post()
  @Roles('INSTRUCTOR')
  create(@Body() dto: CreateProgramDto, @CurrentUser() user: AuthUser) {
    return this.programs.create(user, dto);
  }

  /** Legacy array shape; total in `X-Total-Count`. */
  @Get()
  async findAll(
    @Query() q: PageQueryDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { items, total } = await this.programs.findAll(user, q);
    res.setHeader('X-Total-Count', String(total));
    return items;
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.programs.findOne(user, id);
  }

  @Post(':id/enroll')
  @HttpCode(200)
  enroll(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.programs.enroll(user, id);
  }

  @Delete(':id/enroll')
  leave(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.programs.leave(user, id);
  }

  @Patch(':id')
  @Roles('INSTRUCTOR')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProgramDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.programs.update(user, id, dto);
  }

  /** Replace the ordered course list. */
  @Put(':id/courses')
  @Roles('INSTRUCTOR')
  setCourses(
    @Param('id') id: string,
    @Body() dto: SetProgramCoursesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.programs.setCourses(user, id, dto.courseIds);
  }

  @Post(':id/courses')
  @Roles('INSTRUCTOR')
  addCourse(
    @Param('id') id: string,
    @Body() dto: AddProgramCourseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.programs.addCourse(user, id, dto.courseId);
  }

  @Delete(':id/courses/:courseId')
  @Roles('INSTRUCTOR')
  removeCourse(
    @Param('id') id: string,
    @Param('courseId') courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.programs.removeCourse(user, id, courseId);
  }

  @Delete(':id')
  @Roles('INSTRUCTOR')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.programs.remove(user, id);
  }
}

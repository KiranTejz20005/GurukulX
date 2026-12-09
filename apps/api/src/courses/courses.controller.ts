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
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CoursesService } from './courses.service';
import { CreateCourseDto } from './dto/create-course.dto';
import { UpdateCourseDto } from './dto/update-course.dto';
import { ListCoursesQueryDto } from './dto/list-courses.dto';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';

@Controller('courses')
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  @Post()
  @Roles('INSTRUCTOR')
  create(@Body() dto: CreateCourseDto, @CurrentUser() user: AuthUser) {
    return this.courses.create(user, dto);
  }

  /** Legacy array shape (the dashboard relies on it); total is in the `X-Total-Count` header. */
  @Get()
  async findAll(
    @Query() q: ListCoursesQueryDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { items, total } = await this.courses.findAll(user, q);
    res.setHeader('X-Total-Count', String(total));
    return items;
  }

  /** `:id` is a course id or its slug. */
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.courses.findOne(user, id);
  }

  @Patch(':id')
  @Roles('INSTRUCTOR')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCourseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courses.update(user, id, dto);
  }

  @Post(':id/publish')
  @Roles('INSTRUCTOR')
  @HttpCode(200)
  publish(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.courses.setPublished(user, id, true);
  }

  @Post(':id/unpublish')
  @Roles('INSTRUCTOR')
  @HttpCode(200)
  unpublish(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.courses.setPublished(user, id, false);
  }

  @Delete(':id')
  @Roles('INSTRUCTOR')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.courses.remove(user, id);
  }
}

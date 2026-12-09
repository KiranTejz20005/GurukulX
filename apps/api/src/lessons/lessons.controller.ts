import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { LessonsService } from './lessons.service';
import {
  AssignmentDto,
  CreateLessonDto,
  QuizDto,
} from './dto/create-lesson.dto';
import {
  ReorderLessonDto,
  ReorderLessonsDto,
  UpdateLessonDto,
} from './dto/update-lesson.dto';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';

@Controller('modules/:moduleId/lessons')
export class LessonsController {
  constructor(private readonly lessons: LessonsService) {}

  @Post()
  @Roles('INSTRUCTOR')
  create(
    @Param('moduleId') moduleId: string,
    @Body() dto: CreateLessonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.create(user, moduleId, dto);
  }

  @Get()
  findAll(@Param('moduleId') moduleId: string, @CurrentUser() user: AuthUser) {
    return this.lessons.findAll(user, moduleId);
  }

  @Put('reorder')
  @Roles('INSTRUCTOR')
  reorderAll(
    @Param('moduleId') moduleId: string,
    @Body() dto: ReorderLessonsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.reorderAll(user, moduleId, dto.lessonIds);
  }

  @Get(':id')
  findOne(
    @Param('moduleId') moduleId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.findOne(user, moduleId, id);
  }

  @Patch(':id')
  @Roles('INSTRUCTOR')
  update(
    @Param('moduleId') moduleId: string,
    @Param('id') id: string,
    @Body() dto: UpdateLessonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.update(user, moduleId, id, dto);
  }

  @Patch(':id/reorder')
  @Roles('INSTRUCTOR')
  reorder(
    @Param('moduleId') moduleId: string,
    @Param('id') id: string,
    @Body() dto: ReorderLessonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.reorder(user, moduleId, id, dto.order);
  }

  @Put(':id/quiz')
  @Roles('INSTRUCTOR')
  setQuiz(
    @Param('moduleId') moduleId: string,
    @Param('id') id: string,
    @Body() dto: QuizDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.setQuiz(user, moduleId, id, dto);
  }

  @Put(':id/assignment')
  @Roles('INSTRUCTOR')
  setAssignment(
    @Param('moduleId') moduleId: string,
    @Param('id') id: string,
    @Body() dto: AssignmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.setAssignment(user, moduleId, id, dto);
  }

  @Delete(':id')
  @Roles('INSTRUCTOR')
  remove(
    @Param('moduleId') moduleId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessons.remove(user, moduleId, id);
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { TagsService } from './tags.service';
import {
  CreateTagDto,
  CreateTagGroupDto,
  ListTagsQueryDto,
  UpdateTagDto,
  UpdateTagGroupDto,
} from './dto/tags.dto';
import { PageQueryDto } from '../common/lms/page';
import { Roles, WorkspaceId } from '../auth/decorators';

@Controller('tags')
export class TagsController {
  constructor(private tags: TagsService) {}

  // ---- tag groups (declared before ':id' routes)
  @Get('groups')
  async getGroups(
    @WorkspaceId() ws: string,
    @Query() q: PageQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { items, total } = await this.tags.getGroups(ws, q);
    res.setHeader('X-Total-Count', String(total));
    return items;
  }

  @Post('groups')
  @Roles('INSTRUCTOR')
  createGroup(@WorkspaceId() ws: string, @Body() dto: CreateTagGroupDto) {
    return this.tags.createGroup(ws, dto);
  }

  @Put('groups/:id')
  @Roles('INSTRUCTOR')
  updateGroup(
    @WorkspaceId() ws: string,
    @Param('id') id: string,
    @Body() dto: UpdateTagGroupDto,
  ) {
    return this.tags.updateGroup(id, ws, dto);
  }

  @Delete('groups/:id')
  @Roles('INSTRUCTOR')
  deleteGroup(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.tags.deleteGroup(id, ws);
  }

  // ---- course tagging
  @Post('courses/:courseId/tags/:tagId')
  @Roles('INSTRUCTOR')
  @HttpCode(200)
  assign(
    @WorkspaceId() ws: string,
    @Param('courseId') courseId: string,
    @Param('tagId') tagId: string,
  ) {
    return this.tags.assignTagToCourse(ws, courseId, tagId);
  }

  @Delete('courses/:courseId/tags/:tagId')
  @Roles('INSTRUCTOR')
  unassign(
    @WorkspaceId() ws: string,
    @Param('courseId') courseId: string,
    @Param('tagId') tagId: string,
  ) {
    return this.tags.removeTagFromCourse(ws, courseId, tagId);
  }

  // ---- tags
  @Get()
  async getTags(
    @WorkspaceId() ws: string,
    @Query() q: ListTagsQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { items, total } = await this.tags.getTags(ws, q);
    res.setHeader('X-Total-Count', String(total));
    return items;
  }

  @Post()
  @Roles('INSTRUCTOR')
  createTag(@WorkspaceId() ws: string, @Body() dto: CreateTagDto) {
    return this.tags.createTag(ws, dto);
  }

  @Put(':id')
  @Roles('INSTRUCTOR')
  updateTag(
    @WorkspaceId() ws: string,
    @Param('id') id: string,
    @Body() dto: UpdateTagDto,
  ) {
    return this.tags.updateTag(id, ws, dto);
  }

  @Delete(':id')
  @Roles('INSTRUCTOR')
  deleteTag(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.tags.deleteTag(id, ws);
  }
}

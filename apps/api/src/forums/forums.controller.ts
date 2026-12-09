import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ForumsService } from './forums.service';
import {
  CreateForumDto,
  CreatePostDto,
  ListPostsQueryDto,
  UpdateForumDto,
} from './dto/forums.dto';
import { PageQueryDto } from '../common/lms/page';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';

@Controller('forums')
export class ForumsController {
  constructor(private readonly forums: ForumsService) {}

  /** Legacy array shape; each forum carries `_count.posts` and its 5 newest posts. */
  @Get()
  async findAll(
    @CurrentUser() user: AuthUser,
    @Query() q: PageQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { items, total } = await this.forums.findAll(user.workspaceId, q);
    res.setHeader('X-Total-Count', String(total));
    return items;
  }

  @Post()
  @Roles('INSTRUCTOR')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateForumDto) {
    return this.forums.createForum(user.workspaceId, dto);
  }

  /** Deleting a post: author, or INSTRUCTOR/ADMIN. Declared before ':id'. */
  @Delete('posts/:id')
  deletePost(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.forums.deletePost(user, id);
  }

  @Get(':id')
  findOne(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Query() q: ListPostsQueryDto,
  ) {
    return this.forums.findOne(user.workspaceId, id, q);
  }

  @Patch(':id')
  @Roles('INSTRUCTOR')
  update(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateForumDto,
  ) {
    return this.forums.updateForum(user.workspaceId, id, dto);
  }

  @Delete(':id')
  @Roles('INSTRUCTOR')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.forums.deleteForum(user.workspaceId, id);
  }

  @Get(':id/posts')
  posts(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Query() q: ListPostsQueryDto,
  ) {
    return this.forums.listPosts(user.workspaceId, id, q);
  }

  /** Any member can post/reply; the author is always the authenticated user. */
  @Post(':id/posts')
  createPost(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePostDto,
  ) {
    return this.forums.createPost(user, id, dto.content, dto.parentId);
  }
}

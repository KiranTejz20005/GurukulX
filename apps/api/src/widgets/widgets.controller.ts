import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { WidgetsService } from './widgets.service';
import {
  CreateWidgetDto,
  ListWidgetsQueryDto,
  UpdateWidgetDto,
} from './dto/widgets.dto';
import { Public, Roles, WorkspaceId } from '../auth/decorators';

@Controller('widgets')
export class WidgetsController {
  constructor(private readonly widgets: WidgetsService) {}

  /** Public embed payload: published courses only, no workspace/member data. */
  @Public()
  @Get('embed/:id')
  getPublicEmbed(@Param('id') id: string) {
    return this.widgets.getPublicEmbed(id);
  }

  @Get()
  @Roles('INSTRUCTOR')
  async findAll(
    @WorkspaceId() ws: string,
    @Query() q: ListWidgetsQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { items, total } = await this.widgets.findAll(ws, q);
    res.setHeader('X-Total-Count', String(total));
    return items;
  }

  @Get(':id')
  @Roles('INSTRUCTOR')
  findOne(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.widgets.findOne(id, ws);
  }

  @Get(':id/versions')
  @Roles('INSTRUCTOR')
  versions(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.widgets.versions(id, ws);
  }

  @Post()
  @Roles('INSTRUCTOR')
  create(@WorkspaceId() ws: string, @Body() dto: CreateWidgetDto) {
    return this.widgets.create(ws, dto);
  }

  @Put(':id')
  @Roles('INSTRUCTOR')
  update(
    @WorkspaceId() ws: string,
    @Param('id') id: string,
    @Body() dto: UpdateWidgetDto,
  ) {
    return this.widgets.update(id, ws, dto);
  }

  @Delete(':id')
  @Roles('INSTRUCTOR')
  remove(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.widgets.remove(id, ws);
  }
}

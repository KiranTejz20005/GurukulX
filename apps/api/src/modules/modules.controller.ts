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
import { ModulesService } from './modules.service';
import { CreateModuleDto } from './dto/create-module.dto';
import { UpdateModuleDto } from './dto/update-module.dto';
import { ReorderModuleDto, ReorderModulesDto } from './dto/reorder-module.dto';
import { CurrentUser, Roles } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';

@Controller('courses/:courseId/modules')
export class ModulesController {
  constructor(private readonly modules: ModulesService) {}

  @Post()
  @Roles('INSTRUCTOR')
  create(
    @Param('courseId') courseId: string,
    @Body() dto: CreateModuleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.modules.create(user, courseId, dto);
  }

  @Get()
  findAll(@Param('courseId') courseId: string, @CurrentUser() user: AuthUser) {
    return this.modules.findAll(user, courseId);
  }

  /** Bulk reorder; must be declared before ':id' routes. */
  @Put('reorder')
  @Roles('INSTRUCTOR')
  reorderAll(
    @Param('courseId') courseId: string,
    @Body() dto: ReorderModulesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.modules.reorderAll(user, courseId, dto.moduleIds);
  }

  @Get(':id')
  findOne(
    @Param('courseId') courseId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.modules.findOne(user, courseId, id);
  }

  @Patch(':id')
  @Roles('INSTRUCTOR')
  update(
    @Param('courseId') courseId: string,
    @Param('id') id: string,
    @Body() dto: UpdateModuleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.modules.update(user, courseId, id, dto);
  }

  @Patch(':id/reorder')
  @Roles('INSTRUCTOR')
  reorder(
    @Param('courseId') courseId: string,
    @Param('id') id: string,
    @Body() dto: ReorderModuleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.modules.reorder(user, courseId, id, dto.order);
  }

  @Delete(':id')
  @Roles('INSTRUCTOR')
  remove(
    @Param('courseId') courseId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.modules.remove(user, courseId, id);
  }
}

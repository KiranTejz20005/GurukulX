import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { CurrentUser, Roles, WorkspaceId } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { MediaService } from './media.service';
import { ListMediaQueryDto, UploadUrlDto } from './dto/media.dto';
import { maxUploadBytes } from './media.constants';

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get()
  @Roles('INSTRUCTOR')
  findAll(@WorkspaceId() ws: string, @Query() q: ListMediaQueryDto) {
    return this.media.findAll(ws, q);
  }

  @Get('storage')
  @Roles('INSTRUCTOR')
  storage(@WorkspaceId() ws: string) {
    return this.media.getStorageStats(ws);
  }

  @Post('upload')
  @Roles('INSTRUCTOR')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: maxUploadBytes(), files: 1 },
    }),
  )
  upload(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.media.upload(user.workspaceId, user.id, file);
  }

  @Post('upload-url')
  @Roles('INSTRUCTOR')
  @HttpCode(201)
  uploadUrl(@CurrentUser() user: AuthUser, @Body() dto: UploadUrlDto) {
    return this.media.createUploadUrl(user.workspaceId, user.id, dto);
  }

  @Post(':id/complete')
  @Roles('INSTRUCTOR')
  @HttpCode(200)
  complete(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.media.complete(id, ws);
  }

  @Get(':id')
  @Roles('INSTRUCTOR')
  findOne(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.media.findOne(id, ws);
  }

  @Delete(':id')
  @Roles('INSTRUCTOR')
  remove(@WorkspaceId() ws: string, @Param('id') id: string) {
    return this.media.remove(id, ws);
  }
}

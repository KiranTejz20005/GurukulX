import { PartialType } from '@nestjs/mapped-types';
import { IsString, MaxLength, MinLength, IsOptional } from 'class-validator';
import { Trim } from '../../common/text';
import { PageQueryDto } from '../../common/lms/page';

export class CreateForumDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}
export class UpdateForumDto extends PartialType(CreateForumDto) {}

export class CreatePostDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  content: string;

  /** reply to a top-level post of the same forum (one level of nesting) */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  parentId?: string;
}

export class ListPostsQueryDto extends PageQueryDto {}

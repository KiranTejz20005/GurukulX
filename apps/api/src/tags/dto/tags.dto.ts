import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Trim } from '../../common/text';
import { PartialType } from '@nestjs/mapped-types';
import { PageQueryDto } from '../../common/lms/page';

export class CreateTagGroupDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsIn(['SINGLE', 'MULTI'])
  selectionMode?: 'SINGLE' | 'MULTI';
}
export class UpdateTagGroupDto extends PartialType(CreateTagGroupDto) {}

export class CreateTagDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{3,8}$/, {
    message: 'color must be a hex color like #3b82f6',
  })
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  groupId?: string;
}

export class UpdateTagDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{3,8}$/, {
    message: 'color must be a hex color like #3b82f6',
  })
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  /** `null` detaches the tag from its group */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(64)
  groupId?: string | null;
}

export class ListTagsQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  groupId?: string;
}

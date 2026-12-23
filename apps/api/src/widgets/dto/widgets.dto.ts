import { PartialType } from '@nestjs/mapped-types';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Trim } from '../../common/text';
import { PageQueryDto } from '../../common/lms/page';

export class CreateWidgetDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsIn(['dark', 'light', 'system'])
  theme?: string;

  @IsOptional()
  @IsIn(['grid', 'list', 'carousel'])
  layout?: string;

  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{3,8}$/, {
    message: 'primaryColor must be a hex color like #3b82f6',
  })
  primaryColor?: string;

  /** ordered course ids (must belong to this workspace) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  courseIds?: string[];
}

export class UpdateWidgetDto extends PartialType(CreateWidgetDto) {}

export class ListWidgetsQueryDto extends PageQueryDto {}

import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ReorderModuleDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  order: number;
}

export class ReorderModulesDto {
  /** every module id of the course, in the desired order */
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  moduleIds: string[];
}

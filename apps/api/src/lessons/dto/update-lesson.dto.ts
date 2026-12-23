import { PartialType } from '@nestjs/mapped-types';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreateLessonDto } from './create-lesson.dto';

export class UpdateLessonDto extends PartialType(CreateLessonDto) {
  /** The revision the edits are based on. When the lesson has a newer one, nothing is saved (409). */
  @IsOptional()
  @IsInt()
  @Min(1)
  revision?: number;
}

export class ReorderLessonDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  order: number;
}

export class ReorderLessonsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  lessonIds: string[];
}

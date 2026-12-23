import { LessonType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsDefined,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../../common/text';

export class QuizQuestionDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  id?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  text: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  options?: string[];

  /** string, or string[] for multi-select questions (validated in the service) */
  @IsDefined()
  correctAnswer: string | string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  points?: number;
}

export class QuizDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => QuizQuestionDto)
  questions: QuizQuestionDto[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  passingScore?: number;
}

export class AssignmentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  prompt: string;

  /** omit to keep the current due date, `null` to remove it */
  @IsOptional()
  @IsDateString()
  dueDate?: string | null;
}

export class CreateLessonDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsEnum(LessonType)
  type?: LessonType;

  @IsOptional()
  @IsString()
  @MaxLength(200000)
  content?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  videoUrl?: string;

  /** a READY item of the media library: the video of a VIDEO lesson, an attachment otherwise; `null` detaches it */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  mediaId?: string | null;

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;

  /** free preview: body/video exposed on the public course page */
  @IsOptional()
  @IsBoolean()
  isPreview?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => QuizDto)
  quiz?: QuizDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => AssignmentDto)
  assignment?: AssignmentDto;
}

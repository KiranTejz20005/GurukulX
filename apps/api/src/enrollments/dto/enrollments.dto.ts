import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  MinLength,
  Min,
} from 'class-validator';
import { Trim } from '../../common/text';
import { Transform, Type } from 'class-transformer';
import { normEmails } from '../../common/text';
import { PageQueryDto } from '../../common/lms/page';

export class CompleteLessonDto {
  @IsOptional()
  @IsBoolean()
  completed?: boolean;
}

export class SubmitQuizDto {
  /** questionId -> chosen option (string) or chosen options (string[] for multi-select) */
  @IsObject()
  answers: Record<string, string | string[]>;
}

export class SubmitAssignmentDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(50000)
  content: string;
}

export class GradeSubmissionDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  grade: number;

  /** omit to keep earlier feedback, send an empty string to remove it */
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  feedback?: string;
}

export class SubmissionsQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['all', 'ungraded', 'graded'])
  status?: 'all' | 'ungraded' | 'graded';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  courseId?: string;
}

export class BulkEnrollDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  userIds?: string[];

  @IsOptional()
  @Transform(normEmails)
  @IsArray()
  @ArrayMaxSize(500)
  @IsEmail({}, { each: true })
  emails?: string[];
}

export class CatalogQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

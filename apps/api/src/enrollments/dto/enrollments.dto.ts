import {
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  MinLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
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
}

export class CatalogQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

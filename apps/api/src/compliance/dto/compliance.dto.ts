import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PageQueryDto } from '../../common/admin-pagination';

export const STATUSES = [
  'compliant',
  'expiring_soon',
  'in_grace_period',
  'non_compliant',
  'in_progress',
  'not_started',
  'waived',
] as const;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class LearnersQueryDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(64) courseId?: string;
  @IsOptional() @IsEnum(STATUSES) status?: (typeof STATUSES)[number];
}

export class CreateComplianceCourseDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(240)
  validityMonths?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  gracePeriodDays?: number;
}

export class ComplianceTargetDto {
  @IsString() @MinLength(1) @MaxLength(64) courseId!: string;
  @IsString() @MinLength(1) @MaxLength(64) userId!: string;
}

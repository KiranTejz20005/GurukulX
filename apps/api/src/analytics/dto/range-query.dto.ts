import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class DaysQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days: number =
    30;
  /** Max rows for list endpoints (top-courses, country-breakdown). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number =
    20;
}

export class FunnelQueryDto extends DaysQueryDto {
  @IsOptional() @IsString() @MaxLength(64) courseId?: string;
}

import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export const EVENT_TYPES = [
  'landing_view',
  'course_page_view',
  'enrollment_completed',
  'course_completed',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export const MAX_BATCH = 50;

export class AnalyticsEventItemDto {
  @IsIn(EVENT_TYPES) eventType!: EventType;
  @IsOptional() @IsString() @MaxLength(64) courseId?: string;
  /** Accepted for backwards compatibility with old clients but IGNORED (never trusted). */
  @IsOptional() @IsString() @MaxLength(100) country?: string;
  /** Accepted for backwards compatibility but IGNORED; the User-Agent header is used. */
  @IsOptional() @IsString() @MaxLength(500) userAgent?: string;
}

export class IngestEventBatchDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BATCH)
  @ValidateNested({ each: true })
  @Type(() => AnalyticsEventItemDto)
  events!: AnalyticsEventItemDto[];

  /** Public slug of the workspace the events belong to. Optional when every event carries a courseId. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @Matches(/^[a-z0-9-]{3,40}$/)
  workspaceSlug?: string;
}

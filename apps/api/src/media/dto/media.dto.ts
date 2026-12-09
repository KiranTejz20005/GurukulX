import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class ListMediaQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
  @IsOptional()
  @IsIn(['all', 'image', 'video', 'document', 'other'])
  type?: string;
}

export class UploadUrlDto {
  @IsString() @MinLength(1) @MaxLength(255) filename!: string;
  @IsString() @MinLength(3) @MaxLength(127) mimeType!: string;
  @Type(() => Number) @IsInt() @Min(1) size!: number;
}

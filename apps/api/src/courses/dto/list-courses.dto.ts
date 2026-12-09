import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/lms/page';

export class ListCoursesQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  /** staff only; students always get published courses */
  @IsOptional()
  @IsIn(['true', 'false'])
  published?: 'true' | 'false';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  tagId?: string;
}

import { PartialType } from '@nestjs/mapped-types';
import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';
import { CreateProgramDto } from './create-program.dto';

export class UpdateProgramDto extends PartialType(CreateProgramDto) {}

export class SetProgramCoursesDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  courseIds: string[];
}

export class AddProgramCourseDto {
  @IsString()
  @MaxLength(64)
  courseId: string;
}

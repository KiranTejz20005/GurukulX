import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { normEmails, Trim } from '../../common/text';
import { Role } from '@prisma/client';
import { PageQueryDto } from '../../common/lms/page';

const normEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class MembersQueryDto extends PageQueryDto {
  @IsOptional() @Trim() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsEnum(Role) role?: Role;
}

export class InviteDto {
  @Transform(normEmail) @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @IsEnum(Role) role?: Role;
}

export class BulkInviteDto {
  @Transform(normEmails)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsEmail({}, { each: true })
  @MaxLength(254, { each: true })
  emails!: string[];
  @IsOptional() @IsEnum(Role) role?: Role;
  /** courses to enroll in as soon as the invitation is accepted */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  courseIds?: string[];
}

export class UpdateRoleDto {
  @IsEnum(Role) role!: Role;
}

export class ResetProgressDto {
  @IsString() @MinLength(1) @MaxLength(64) courseId!: string;
  @IsString() @MinLength(1) @MaxLength(64) userId!: string;
}

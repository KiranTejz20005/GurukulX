import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Role } from '@prisma/client';
import { PageQueryDto } from '../../common/admin-pagination';

const normEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class MembersQueryDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsEnum(Role) role?: Role;
}

export class InviteDto {
  @Transform(normEmail) @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @IsEnum(Role) role?: Role;
}

export class UpdateRoleDto {
  @IsEnum(Role) role!: Role;
}

export class ResetProgressDto {
  @IsString() @MinLength(1) @MaxLength(64) courseId!: string;
  @IsString() @MinLength(1) @MaxLength(64) userId!: string;
}

import { Transform } from 'class-transformer';
import { Trim } from '../../common/text';
import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const normEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
export const PASSWORD_RE = /^(?=.*[A-Z])(?=.*[0-9]).{8,128}$/;
export const PASSWORD_MSG =
  'Password must be 8-128 characters with at least one uppercase letter and one number';

export class SignupDto {
  @Transform(normEmail) @IsEmail() email!: string;
  @Trim() @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @Matches(PASSWORD_RE, { message: PASSWORD_MSG }) password!: string;
  @Trim() @IsOptional() @IsString() @MaxLength(100) workspaceName?: string;
}

export class LoginDto {
  @Transform(normEmail) @IsEmail() email!: string;
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
  @IsOptional() @IsString() workspaceId?: string;
}

export class RefreshDto {
  /** Omitted by browsers, which send the httpOnly cookie instead. */
  @IsOptional() @IsString() @MinLength(10) refreshToken?: string;
}

export class ForgotPasswordDto {
  @Transform(normEmail) @IsEmail() email!: string;
}

export class ResetPasswordDto {
  @IsString() @MinLength(10) token!: string;
  @Matches(PASSWORD_RE, { message: PASSWORD_MSG }) newPassword!: string;
}

export class AcceptInviteDto {
  @IsString() @MinLength(10) token!: string;
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}

export class SwitchWorkspaceDto {
  @IsString() workspaceId!: string;
}

export class VerifyEmailDto {
  @IsString() @MinLength(10) @MaxLength(200) token!: string;
}

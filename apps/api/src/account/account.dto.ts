import {
  IsBoolean,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Trim } from '../common/text';
import { PASSWORD_MSG, PASSWORD_RE } from '../auth/dto/auth.dto';

export class UpdateAccountDto {
  @ValidateIf((_, v) => v !== undefined)
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ValidateIf((_, v) => v !== undefined)
  @IsBoolean()
  emailNotifications?: boolean;
}

export class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(128) currentPassword!: string;
  @Matches(PASSWORD_RE, { message: PASSWORD_MSG }) newPassword!: string;
}

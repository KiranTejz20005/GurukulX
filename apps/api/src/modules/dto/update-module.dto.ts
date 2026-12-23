import { IsString, MaxLength, MinLength } from 'class-validator';
import { Trim } from '../../common/text';

export class UpdateModuleDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;
}

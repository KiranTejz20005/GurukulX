import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Trim } from '../common/text';
import { WEBHOOK_EVENTS } from '../events/events.types';

export class CreateWebhookDto {
  @Trim() @IsString() @MaxLength(2048) url!: string;
  @Trim() @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(WEBHOOK_EVENTS, { each: true })
  events!: string[];
}

const given = () => ValidateIf((_, v) => v !== undefined);

export class UpdateWebhookDto {
  @given() @Trim() @IsString() @MaxLength(2048) url?: string;
  @Trim() @IsOptional() @IsString() @MaxLength(200) description?: string;
  @given()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(WEBHOOK_EVENTS, { each: true })
  events?: string[];
  @given() @IsBoolean() active?: boolean;
}

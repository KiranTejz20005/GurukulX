import { Transform, Type } from 'class-transformer';
import {
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
  IsNotIn,
  IsUrl,
} from 'class-validator';
import { RESERVED_SLUGS } from '../workspace-slug';

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const DOMAIN_RE =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class BrandingDto {
  @IsOptional()
  @Matches(HEX, { message: 'primaryColor must be a hex color like #3b82f6' })
  primaryColor?: string;
  @IsOptional()
  @Matches(HEX, { message: 'secondaryColor must be a hex color' })
  secondaryColor?: string;
  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(500)
  logoUrl?: string;
  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(500)
  faviconUrl?: string;
  @IsOptional() @IsString() @MaxLength(100) displayName?: string;
  @IsOptional() @IsString() @MaxLength(200) tagline?: string;
  @IsOptional() @IsString() @MaxLength(100) fontFamily?: string;
}

export class CreateWorkspaceDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(100) name!: string;
  /** Optional; generated from the name when omitted. Lowercase letters, digits and hyphens (3-40 chars). */
  @IsOptional()
  @Transform(lower)
  @Matches(SLUG_RE, {
    message: 'slug must be 3-40 chars: lowercase letters, digits, hyphens',
  })
  @IsNotIn([...RESERVED_SLUGS], { message: 'That slug is reserved' })
  slug?: string;
}

export class UpdateWorkspaceDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;
  @IsOptional()
  @Transform(lower)
  @Matches(SLUG_RE, {
    message: 'slug must be 3-40 chars: lowercase letters, digits, hyphens',
  })
  @IsNotIn([...RESERVED_SLUGS], { message: 'That slug is reserved' })
  slug?: string;
  /** `null` clears the custom domain. */
  @IsOptional()
  @Transform(lower)
  @Matches(DOMAIN_RE, { message: 'customDomain must be a valid hostname' })
  customDomain?: string | null;
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => BrandingDto)
  branding?: BrandingDto | null;
}

export class DeleteWorkspaceDto {
  @IsString() @MinLength(1) @MaxLength(60) confirmSlug!: string;
}

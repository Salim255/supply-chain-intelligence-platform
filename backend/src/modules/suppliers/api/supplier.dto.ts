import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../../../common/pagination/pagination';

export const MONEY_REGEX = /^\d{1,14}(\.\d{1,4})?$/;
export const MONEY_MESSAGE = 'must be a non-negative decimal string with at most 4 decimals, e.g. "50.00"';

export class CreateSupplierDto {
  @ApiProperty({ example: 'ACME' })
  @IsString()
  @MaxLength(32)
  code: string;

  @ApiProperty({ example: 'Acme Components (synthetic)' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @ApiPropertyOptional({ example: 'orders@acme.example' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(40)
  phone?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(200)
  website?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(200)
  addressLine1?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120)
  city?: string | null;

  @ApiPropertyOptional({ example: 'DE' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @Matches(/^[A-Za-z]{2}$/)
  countryCode?: string | null;

  @ApiProperty({ example: 'EUR' })
  @Matches(/^[A-Za-z]{3}$/, { message: 'currency must be an ISO 4217 code' })
  currency: string;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermsDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(4000)
  notes?: string | null;
}

export class UpdateSupplierDto extends PartialType(CreateSupplierDto) {}

export class SupplierStatusDto {
  @ApiProperty({ enum: ['active', 'on_hold', 'archived'] })
  @IsIn(['active', 'on_hold', 'archived'])
  status: 'active' | 'on_hold' | 'archived';
}

export class SupplierContactDto {
  @ApiProperty({ example: 'Jordan Example' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  roleTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== '')
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class CreateSupplierProductDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productVariantId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  supplierSku?: string;

  @ApiProperty({ example: '50.00', description: 'Unit purchase price (decimal string)' })
  @IsString()
  @Matches(MONEY_REGEX, { message: `purchasePrice ${MONEY_MESSAGE}` })
  purchasePrice: string;

  @ApiPropertyOptional({ example: 'EUR', description: "Defaults to the supplier's currency" })
  @IsOptional()
  @Matches(/^[A-Za-z]{3}$/)
  currency?: string;

  @ApiProperty({ example: 14, description: 'Expected lead time in days' })
  @IsInt()
  @Min(0)
  @Max(3650)
  leadTimeDays: number;

  @ApiPropertyOptional({ example: 10, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  minOrderQuantity?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPreferred?: boolean;
}

export class UpdateSupplierProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  supplierSku?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX, { message: `purchasePrice ${MONEY_MESSAGE}` })
  purchasePrice?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  leadTimeDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  minOrderQuantity?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPreferred?: boolean;

  @ApiPropertyOptional({ enum: ['active', 'inactive'] })
  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';
}

export class SupplierListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['active', 'on_hold', 'archived'] })
  @IsOptional()
  @IsIn(['active', 'on_hold', 'archived'])
  status?: 'active' | 'on_hold' | 'archived';
}

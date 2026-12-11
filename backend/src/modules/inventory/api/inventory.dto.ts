import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  NotEquals,
} from 'class-validator';
import { PageQueryDto } from '../../../common/pagination/pagination';

export const ADJUSTMENT_KINDS = ['opening_stock', 'adjustment', 'issue'] as const;
export const MOVEMENT_TYPES = [
  'receipt',
  'opening_stock',
  'adjustment_in',
  'adjustment_out',
  'issue',
] as const;

const MAX_QUANTITY = 1_000_000_000;

export class CreateAdjustmentDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Client-generated id. Re-sending the same request with the same id is a safe retry.',
  })
  @IsUUID()
  operationId: string;

  @ApiProperty({ enum: ADJUSTMENT_KINDS })
  @IsIn(ADJUSTMENT_KINDS)
  kind: (typeof ADJUSTMENT_KINDS)[number];

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productVariantId: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  storageLocationId: string;

  @ApiProperty({
    example: -3,
    description: 'Signed whole units: opening stock > 0, issue < 0, adjustment either direction.',
  })
  @IsInt()
  @NotEquals(0)
  @Min(-MAX_QUANTITY)
  @Max(MAX_QUANTITY)
  quantity: number;

  @ApiPropertyOptional({ example: 'Cycle count correction', description: 'Required for adjustments.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class BalanceQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  productVariantId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  storageLocationId?: string;

  @ApiPropertyOptional({ description: 'Include rows whose on-hand quantity is zero', default: false })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeZero?: boolean;
}

export class MovementQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  productVariantId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  storageLocationId?: string;

  @ApiPropertyOptional({ enum: MOVEMENT_TYPES })
  @IsOptional()
  @IsIn(MOVEMENT_TYPES)
  movementType?: (typeof MOVEMENT_TYPES)[number];

  @ApiPropertyOptional({ format: 'uuid', description: 'Business document (adjustment or goods receipt) id' })
  @IsOptional()
  @IsUUID()
  referenceId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsISO8601()
  to?: string;
}

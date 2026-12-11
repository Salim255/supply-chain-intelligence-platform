import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MONEY_PATTERN } from '../../../common/money/money';
import { PageQueryDto } from '../../../common/pagination/pagination';

const MAX_QUANTITY = 1_000_000_000;
export const PO_STATUSES = ['draft', 'confirmed', 'partially_received', 'received', 'cancelled'] as const;

export class PurchaseOrderLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productVariantId: string;

  @ApiProperty({ example: 100, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;

  @ApiPropertyOptional({
    example: '50.00',
    description: "Decimal string. Defaults to the supplier's catalog price for the SKU.",
  })
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'unitPrice must be a non-negative amount with at most 4 decimals' })
  unitPrice?: string;
}

export class CreatePurchaseOrderDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  supplierId: string;

  @ApiProperty({ format: 'uuid', description: 'Destination warehouse' })
  @IsUUID()
  warehouseId: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsISO8601({ strict: true })
  expectedDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiPropertyOptional({ type: [PurchaseOrderLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  lines?: PurchaseOrderLineDto[];
}

export class UpdatePurchaseOrderDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ example: '2026-12-31', nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true })
  expectedDate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class UpdatePurchaseOrderLineDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity?: number;

  @ApiPropertyOptional({ example: '49.50' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'unitPrice must be a non-negative amount with at most 4 decimals' })
  unitPrice?: string;
}

export class PurchaseOrderListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: PO_STATUSES })
  @IsOptional()
  @IsIn(PO_STATUSES)
  status?: (typeof PO_STATUSES)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

export class ReceiptLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  purchaseOrderLineId: string;

  @ApiProperty({ example: 60, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;

  @ApiProperty({ format: 'uuid', description: "Storage location in the order's destination warehouse" })
  @IsUUID()
  storageLocationId: string;
}

export class CreateReceiptDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Client-generated id. Re-sending the same receipt with the same id does not receive twice.',
  })
  @IsUUID()
  operationId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiProperty({ type: [ReceiptLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ReceiptLineDto)
  lines: ReceiptLineDto[];
}

export class ReceiptListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  purchaseOrderId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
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

export class SalesOrderLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productVariantId: string;

  @ApiProperty({ example: 10, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;

  @ApiProperty({ example: '79.90', description: 'Decimal string in the order currency' })
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'unitPrice must be a non-negative amount with at most 4 decimals' })
  unitPrice: string;
}

export class UpdateSalesOrderLineDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity?: number;

  @ApiPropertyOptional({ example: '75.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'unitPrice must be a non-negative amount with at most 4 decimals' })
  unitPrice?: string;
}

export class CreateSalesOrderDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  customerId: string;

  @ApiPropertyOptional({ format: 'uuid', description: "Defaults to the customer's default shipping address" })
  @IsOptional()
  @IsUUID()
  shippingAddressId?: string;

  @ApiPropertyOptional({ example: '2099-01-31' })
  @IsOptional()
  @IsISO8601({ strict: true })
  requestedDate?: string;

  @ApiPropertyOptional({ example: 'PO-4711' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  customerReference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiPropertyOptional({ type: [SalesOrderLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SalesOrderLineDto)
  lines?: SalesOrderLineDto[];
}

export class UpdateSalesOrderDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  shippingAddressId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true })
  requestedDate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(80)
  customerReference?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class SalesOrderListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['draft', 'cancelled'] })
  @IsOptional()
  @IsIn(['draft', 'cancelled'])
  status?: 'draft' | 'cancelled';

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;
}

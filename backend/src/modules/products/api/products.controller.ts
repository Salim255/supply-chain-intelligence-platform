import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions, Tenant } from '../../../common/auth/decorators';
import { Permission } from '../../../common/auth/permissions';
import type { TenantContext } from '../../../common/auth/request-context';
import { ProductsService } from '../application/products.service';
import { ProductsRepository } from '../persistence/products.repository';
import {
  CategoryDto,
  CreateProductDto,
  CreateUnitOfMeasureDto,
  CreateVariantDto,
  ProductListQueryDto,
  UpdateProductDto,
  UpdateVariantDto,
  VariantListQueryDto,
} from './product.dto';

const Read = () => RequirePermissions(Permission.ProductsRead);
const Write = () => RequirePermissions(Permission.ProductsWrite);

@ApiTags('Products and SKUs')
@Controller()
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly repository: ProductsRepository,
  ) {}

  // Units of measure
  @Get('units-of-measure')
  @Read()
  listUnits(@Tenant() ctx: TenantContext) {
    return this.repository.listUnits(ctx.organizationId);
  }

  @Post('units-of-measure')
  @Write()
  createUnit(@Tenant() ctx: TenantContext, @Body() dto: CreateUnitOfMeasureDto) {
    return this.products.createUnit(ctx, dto);
  }

  // Categories
  @Get('product-categories')
  @Read()
  listCategories(@Tenant() ctx: TenantContext) {
    return this.repository.listCategories(ctx.organizationId);
  }

  @Post('product-categories')
  @Write()
  createCategory(@Tenant() ctx: TenantContext, @Body() dto: CategoryDto) {
    return this.products.createCategory(ctx, dto);
  }

  @Patch('product-categories/:id')
  @Write()
  updateCategory(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CategoryDto,
  ) {
    return this.products.updateCategory(ctx, id, dto);
  }

  @Delete('product-categories/:id')
  @Write()
  @HttpCode(204)
  async deleteCategory(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.products.deleteCategory(ctx, id);
  }

  // Products
  @Get('products')
  @Read()
  @ApiOperation({ summary: 'Search products (name, brand, SKU) with category/status filters' })
  listProducts(@Tenant() ctx: TenantContext, @Query() query: ProductListQueryDto) {
    return this.repository.listProducts(ctx.organizationId, query);
  }

  @Post('products')
  @Write()
  @ApiOperation({ summary: 'Create a product, optionally with its first SKUs' })
  createProduct(@Tenant() ctx: TenantContext, @Body() dto: CreateProductDto) {
    return this.products.createProduct(ctx, dto);
  }

  @Get('products/:id')
  @Read()
  getProduct(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.repository.getProduct(ctx.organizationId, id);
  }

  @Patch('products/:id')
  @Write()
  updateProduct(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.products.updateProduct(ctx, id, dto);
  }

  @Post('products/:id/archive')
  @Write()
  @HttpCode(200)
  archiveProduct(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.setProductStatus(ctx, id, 'archived');
  }

  @Post('products/:id/activate')
  @Write()
  @HttpCode(200)
  activateProduct(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.setProductStatus(ctx, id, 'active');
  }

  @Delete('products/:id')
  @Write()
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete a never-used product; referenced products must be archived instead (409)',
  })
  async deleteProduct(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.products.deleteProduct(ctx, id);
  }

  @Post('products/:id/variants')
  @Write()
  @ApiOperation({ summary: 'Add a SKU to a product' })
  addVariant(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateVariantDto,
  ) {
    return this.products.addVariant(ctx, id, dto);
  }

  // SKUs
  @Get('variants')
  @Read()
  @ApiOperation({ summary: 'Search SKUs (used by pickers in purchasing, sales and inventory forms)' })
  listVariants(@Tenant() ctx: TenantContext, @Query() query: VariantListQueryDto) {
    return this.repository.listVariants(ctx.organizationId, query);
  }

  @Get('variants/:id')
  @Read()
  @ApiOperation({ summary: 'SKU details including supplier offers' })
  getVariant(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.repository.getVariant(ctx.organizationId, id);
  }

  @Patch('variants/:id')
  @Write()
  updateVariant(
    @Tenant() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVariantDto,
  ) {
    return this.products.updateVariant(ctx, id, dto);
  }

  @Post('variants/:id/archive')
  @Write()
  @HttpCode(200)
  archiveVariant(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.setVariantStatus(ctx, id, 'archived');
  }

  @Post('variants/:id/activate')
  @Write()
  @HttpCode(200)
  activateVariant(@Tenant() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.products.setVariantStatus(ctx, id, 'active');
  }
}

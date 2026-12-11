import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { TenantContext } from '../../../common/auth/request-context';
import { NotFoundError } from '../../../common/errors/domain-errors';
import { isUniqueViolation } from '../../../common/errors/postgres-errors';
import { optionalText } from '../../../common/domain/codes';
import { assertSameRequest, requestHash } from '../../../common/persistence/idempotency';
import { classifyAdjustment } from '../../../engine/inventory/stock-rules';
import { AuditService } from '../../audit/audit.service';
import { CreateAdjustmentDto } from '../api/inventory.dto';
import { AdjustmentView, InventoryRepository } from '../persistence/inventory.repository';
import { INVENTORY_LEDGER, InventoryLedger } from './inventory-ledger';

export interface AdjustmentResult {
  replayed: boolean;
  adjustment: AdjustmentView;
}

@Injectable()
export class InventoryService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(INVENTORY_LEDGER) private readonly ledger: InventoryLedger,
    private readonly repository: InventoryRepository,
    private readonly audit: AuditService,
  ) {}

  /**
   * Record opening stock, a correction or an issue. Idempotent per operationId:
   * a retry of the same request returns the original result without moving stock again.
   */
  async adjust(ctx: TenantContext, dto: CreateAdjustmentDto): Promise<AdjustmentResult> {
    const reason = optionalText(dto.reason);
    const movementType = classifyAdjustment(dto.kind, dto.quantity, reason);
    const hash = requestHash({
      kind: dto.kind,
      productVariantId: dto.productVariantId,
      storageLocationId: dto.storageLocationId,
      quantity: dto.quantity,
      reason,
    });

    const replay = await this.findExisting(ctx, dto.operationId, hash);
    if (replay) return replay;

    try {
      const adjustment = await this.dataSource.transaction(async (m) => {
        const [loc] = await m.query<Array<{ warehouse_id: string }>>(
          `SELECT warehouse_id FROM storage_locations WHERE organization_id = $1 AND id = $2`,
          [ctx.organizationId, dto.storageLocationId],
        );
        if (!loc) throw new NotFoundError('Storage location');
        const [row] = await m.query<Array<{ id: string }>>(
          `INSERT INTO inventory_adjustments
             (organization_id, operation_id, request_hash, kind, product_variant_id, warehouse_id,
              storage_location_id, quantity, reason, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [
            ctx.organizationId,
            dto.operationId,
            hash,
            dto.kind,
            dto.productVariantId,
            loc.warehouse_id,
            dto.storageLocationId,
            dto.quantity,
            reason,
            ctx.userId,
          ],
        );
        const [movement] = await this.ledger.post(m, {
          organizationId: ctx.organizationId,
          operationId: dto.operationId,
          movementType,
          referenceType: 'inventory_adjustment',
          referenceId: row.id,
          reason,
          userId: ctx.userId,
          lines: [
            {
              productVariantId: dto.productVariantId,
              storageLocationId: dto.storageLocationId,
              quantity: dto.quantity,
            },
          ],
        });
        await this.audit.record(
          {
            organizationId: ctx.organizationId,
            actorUserId: ctx.userId,
            action: `inventory.${movementType}`,
            entityType: 'inventory_adjustment',
            entityId: row.id,
            summary: `${dto.quantity > 0 ? '+' : ''}${dto.quantity} units (balance ${movement.balanceAfter})`,
            metadata: {
              productVariantId: dto.productVariantId,
              storageLocationId: dto.storageLocationId,
              quantity: dto.quantity,
              balanceAfter: movement.balanceAfter,
              reason,
            },
            ip: ctx.ip,
          },
          m,
        );
        return (await this.repository.adjustment(ctx.organizationId, row.id, m))!;
      });
      return { replayed: false, adjustment };
    } catch (e) {
      // A concurrent request with the same operation id won the race: treat as a retry.
      if (isUniqueViolation(e, 'uq_inventory_adjustments_operation')) {
        const existing = await this.findExisting(ctx, dto.operationId, hash);
        if (existing) return existing;
      }
      throw e;
    }
  }

  private async findExisting(
    ctx: TenantContext,
    operationId: string,
    hash: string,
  ): Promise<AdjustmentResult | null> {
    const [existing] = await this.dataSource.query<Array<{ id: string; request_hash: string }>>(
      `SELECT id, request_hash FROM inventory_adjustments WHERE organization_id = $1 AND operation_id = $2`,
      [ctx.organizationId, operationId],
    );
    if (!existing) return null;
    assertSameRequest(existing.request_hash, hash);
    return {
      replayed: true,
      adjustment: (await this.repository.adjustment(ctx.organizationId, existing.id))!,
    };
  }
}

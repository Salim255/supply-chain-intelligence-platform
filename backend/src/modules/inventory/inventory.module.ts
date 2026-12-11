import { Module } from '@nestjs/common';
import { InventoryController } from './api/inventory.controller';
import { INVENTORY_LEDGER, PostgresInventoryLedger } from './application/inventory-ledger';
import { InventoryService } from './application/inventory.service';
import { InventoryRepository } from './persistence/inventory.repository';

/**
 * Owns stock: balances, the movement ledger and manual adjustments. Other
 * modules change stock only through the INVENTORY_LEDGER port.
 */
@Module({
  controllers: [InventoryController],
  providers: [
    InventoryService,
    InventoryRepository,
    { provide: INVENTORY_LEDGER, useClass: PostgresInventoryLedger },
  ],
  exports: [INVENTORY_LEDGER, InventoryRepository],
})
export class InventoryModule {}

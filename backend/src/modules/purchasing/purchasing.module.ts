import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { PurchasingController } from './api/purchasing.controller';
import { PurchasingService } from './application/purchasing.service';
import { PurchasingRepository } from './persistence/purchasing.repository';

/** Purchase orders and goods receipts. Stock changes go through the inventory ledger port. */
@Module({
  imports: [InventoryModule],
  controllers: [PurchasingController],
  providers: [PurchasingService, PurchasingRepository],
})
export class PurchasingModule {}

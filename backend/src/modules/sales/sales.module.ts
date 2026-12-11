import { Module } from '@nestjs/common';
import { SalesController } from './api/sales.controller';
import { SalesService } from './application/sales.service';
import { SalesRepository } from './persistence/sales.repository';

/** Draft sales orders. Deliberately has no dependency on the inventory ledger in V0.1. */
@Module({
  controllers: [SalesController],
  providers: [SalesService, SalesRepository],
})
export class SalesModule {}

import { Module } from '@nestjs/common';
import { WarehousesController } from './api/warehouses.controller';
import { WarehousesService } from './application/warehouses.service';
import { WarehousesRepository } from './persistence/warehouses.repository';

@Module({
  controllers: [WarehousesController],
  providers: [WarehousesService, WarehousesRepository],
  exports: [WarehousesRepository],
})
export class WarehousesModule {}

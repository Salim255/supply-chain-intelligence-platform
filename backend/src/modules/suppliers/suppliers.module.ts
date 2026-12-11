import { Module } from '@nestjs/common';
import { SuppliersController } from './api/suppliers.controller';
import { SuppliersService } from './application/suppliers.service';
import { SuppliersRepository } from './persistence/suppliers.repository';

@Module({
  controllers: [SuppliersController],
  providers: [SuppliersService, SuppliersRepository],
})
export class SuppliersModule {}

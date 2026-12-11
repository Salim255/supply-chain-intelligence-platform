import { Module } from '@nestjs/common';
import { CustomersController } from './api/customers.controller';
import { CustomersService } from './application/customers.service';
import { CustomersRepository } from './persistence/customers.repository';

@Module({
  controllers: [CustomersController],
  providers: [CustomersService, CustomersRepository],
})
export class CustomersModule {}

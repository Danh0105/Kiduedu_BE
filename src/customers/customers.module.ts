import { Module } from '@nestjs/common';
import { CustomerLookupController, CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({
  controllers: [CustomersController, CustomerLookupController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}

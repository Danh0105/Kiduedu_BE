import { Module } from '@nestjs/common';
import { CustomersModule } from 'src/customers/customers.module';
import { CustomerProductsController } from './customer-products.controller';
import { CustomerProductsService } from './customer-products.service';

@Module({
  imports: [CustomersModule],
  controllers: [CustomerProductsController],
  providers: [CustomerProductsService],
})
export class CustomerProductsModule {}

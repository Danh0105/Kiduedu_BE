import { Module } from '@nestjs/common';
import { CustomersModule } from 'src/customers/customers.module';
import { SalesAdminController, SalesMeController } from './sales.controller';
import { SalesService } from './sales.service';

/** Tài khoản sale: khách giới thiệu (customer_sale), đơn phụ trách (orders.sale_id), KPI. */
@Module({
  imports: [CustomersModule],
  controllers: [SalesMeController, SalesAdminController],
  providers: [SalesService],
})
export class SalesModule {}

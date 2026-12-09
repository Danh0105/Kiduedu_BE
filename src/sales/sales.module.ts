import { Module } from '@nestjs/common';
import { CustomerAddressModule } from 'src/customer-address/customer-address.module';
import { CustomersModule } from 'src/customers/customers.module';
import { OrdersModule } from 'src/orders/order.module';
import { TaxInformationModule } from 'src/tax-information/tax-information.module';
import { SalesAdminController, SalesMeController } from './sales.controller';
import { SalesService } from './sales.service';

/** Tài khoản sale: khách giới thiệu (customer_sale), tạo đơn cho khách, đơn phụ trách (orders.sale_id), KPI. */
@Module({
  imports: [CustomersModule, CustomerAddressModule, TaxInformationModule, OrdersModule],
  controllers: [SalesMeController, SalesAdminController],
  providers: [SalesService],
})
export class SalesModule {}

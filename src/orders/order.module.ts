import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomerAddressModule } from 'src/customer-address/customer-address.module';
import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { CheckoutService } from './checkout.service';
import { CustomersModule } from 'src/customers/customers.module';
import { EmailQueueModule } from 'src/email/email.queue.module';

import { ProductModule } from 'src/products/product.module';
import { AdminActivityModule } from 'src/admin/admin-activity.module';
import { ProductVariantInventory } from 'src/inventory/entities/product-variant-inventory.entity';
import { InventoryReceiptItem } from 'src/inventory-receipt/entities/inventory-receipt-item.entity';
import { InventoryReceipt } from 'src/inventory-receipt/entities/inventory-receipt.entity';
import { InventoryModule } from 'src/inventory/inventory.module';
import { InventoryBatchModule } from 'src/inventory-batch/inventory-batch.module';
import { PaymentMethodsModule } from 'src/payment-methods/payment-methods.module';
import { GhnModule } from 'src/shipping/ghn.module';
import { TaxInformationModule } from 'src/tax-information/tax-information.module';

@Module({
  imports: [
    CustomerAddressModule,
    CustomersModule,
    TaxInformationModule,
    GhnModule,
    EmailQueueModule,
    TypeOrmModule.forFeature([
      Order,
      OrderItem,
      InventoryReceipt,
      InventoryReceiptItem,
      ProductVariantInventory,
    ]),
    ProductModule,
    AdminActivityModule,
    InventoryModule,
    InventoryBatchModule,
    PaymentMethodsModule,
  ],

  controllers: [OrdersController],
  providers: [OrdersService, CheckoutService],
  exports: [OrdersService, CheckoutService],
})
export class OrdersModule {}

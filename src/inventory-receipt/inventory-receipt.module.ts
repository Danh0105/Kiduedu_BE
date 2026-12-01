import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { InventoryReceipt } from './entities/inventory-receipt.entity';
import { InventoryReceiptItem } from './entities/inventory-receipt-item.entity';
import { ProductVariantInventory } from '../inventory/entities/product-variant-inventory.entity';

import { InventoryReceiptService } from './inventory-receipt.service';
import { InventoryReceiptController } from './inventory-receipt.controller';
import { InventoryDailySnapshotModule } from 'src/inventory-daily-snapshot/inventory-daily-snapshot.module';
import { InventoryTransactionModule } from 'src/inventory-transactions/inventory-transaction.module';
import { ProductDetailsModule } from 'src/product-details/product-details.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([InventoryReceipt, InventoryReceiptItem, ProductVariantInventory]),
    InventoryTransactionModule,
    InventoryDailySnapshotModule,
    ProductDetailsModule,
  ],
  providers: [InventoryReceiptService],
  controllers: [InventoryReceiptController],
})
export class InventoryReceiptModule {}

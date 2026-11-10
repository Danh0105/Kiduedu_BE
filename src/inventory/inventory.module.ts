import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryService } from './inventory.service';
import { ProductVariantInventory } from './entities/product-variant-inventory.entity';
import { InventoryReceipt } from '../inventory-receipt/entities/inventory-receipt.entity';
import { InventoryReceiptItem } from '../inventory-receipt/entities/inventory-receipt-item.entity';
import { InventoryTransaction } from '../inventory-transactions/entities/inventory-transaction.entity';
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProductVariantInventory,
      InventoryReceipt,
      InventoryReceiptItem,
      InventoryTransaction,
    ]),
  ],
  providers: [InventoryService],
  exports: [InventoryService, TypeOrmModule],
})
export class InventoryModule {}

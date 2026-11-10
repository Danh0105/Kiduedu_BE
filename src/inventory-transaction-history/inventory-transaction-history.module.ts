import { Module } from '@nestjs/common';
import { InventoryTransactionHistoryService } from './inventory-transaction-history.service';

@Module({
  providers: [InventoryTransactionHistoryService],
  exports: [InventoryTransactionHistoryService],
})
export class InventoryTransactionHistoryModule {}

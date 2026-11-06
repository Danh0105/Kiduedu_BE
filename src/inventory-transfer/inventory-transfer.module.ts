import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { InventoryTransfer } from './entities/inventory-transfer.entity';
import { InventoryTransferItem } from './entities/inventory-transfer-item.entity';
import { ProductVariantInventory } from '../inventory/entities/product-variant-inventory.entity';

import { InventoryTransferService } from './inventory-transfer.service';
import { InventoryTransferController } from './inventory-transfer.controller';
import { InventoryDailySnapshotModule } from 'src/inventory-daily-snapshot/inventory-daily-snapshot.module';
import { InventoryTransactionModule } from 'src/inventory-transactions/inventory-transaction.module';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            InventoryTransfer,
            InventoryTransferItem,
            ProductVariantInventory,
        ]),
        InventoryTransactionModule,
        InventoryDailySnapshotModule,
    ],
    providers: [InventoryTransferService],
    controllers: [InventoryTransferController],
})
export class InventoryTransferModule { }
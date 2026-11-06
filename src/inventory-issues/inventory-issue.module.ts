import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { InventoryIssue } from './entities/inventory-issue.entity';
import { InventoryIssueItem } from './entities/inventory-issue-item.entity';
import { ProductVariantInventory } from '../inventory/entities/product-variant-inventory.entity';

import { InventoryIssueService } from './inventory-issue.service';
import { InventoryIssueController } from './inventory-issue.controller';
import { InventoryTransactionModule } from 'src/inventory-transactions/inventory-transaction.module';
import { InventoryDailySnapshotModule } from 'src/inventory-daily-snapshot/inventory-daily-snapshot.module';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            InventoryIssue,
            InventoryIssueItem,
            ProductVariantInventory,
        ]),
        InventoryTransactionModule,
        InventoryDailySnapshotModule,
    ],
    providers: [InventoryIssueService],
    controllers: [InventoryIssueController],
})
export class InventoryIssueModule { }
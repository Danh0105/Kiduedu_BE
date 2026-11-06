import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { InventoryTransaction } from './entities/inventory-transaction.entity';

import { InventoryTransactionService } from './inventory-transaction.service';
import { InventoryTransactionController } from './inventory-transaction.controller';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            InventoryTransaction,
        ]),
    ],
    providers: [
        InventoryTransactionService,
    ],
    controllers: [
        InventoryTransactionController,
    ],
    exports: [
        InventoryTransactionService,
    ],
})
export class InventoryTransactionModule { }
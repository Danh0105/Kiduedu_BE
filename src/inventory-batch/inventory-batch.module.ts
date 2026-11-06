import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { InventoryBatch } from './inventory-batch.entity';
import { InventoryBatchService } from './inventory-batch.service';
import { InventoryBatchController } from './inventory-batch.controller';

@Module({
    imports: [TypeOrmModule.forFeature([InventoryBatch])],
    controllers: [InventoryBatchController],
    providers: [InventoryBatchService],
    exports: [InventoryBatchService],
})
export class InventoryBatchModule { }
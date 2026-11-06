import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { InventoryDailySnapshot } from './inventory-daily-snapshot.entity';

import { InventoryDailySnapshotService } from './inventory-daily-snapshot.service';
import { InventoryDailySnapshotController } from './inventory-daily-snapshot.controller';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            InventoryDailySnapshot,
        ]),
    ],
    providers: [
        InventoryDailySnapshotService,
    ],
    controllers: [
        InventoryDailySnapshotController,
    ],
    exports: [
        InventoryDailySnapshotService,
    ],
})
export class InventoryDailySnapshotModule { }
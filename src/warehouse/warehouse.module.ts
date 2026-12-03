import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Warehouse } from './warehouse.entity';
import { WarehouseService } from './warehouse.service';
import { WarehouseController } from './warehouse.controller';
import { WarehouseOverviewService } from './warehouse-overview.service';

@Module({
  imports: [TypeOrmModule.forFeature([Warehouse])],
  providers: [WarehouseService, WarehouseOverviewService],
  controllers: [WarehouseController],
  exports: [WarehouseService],
})
export class WarehouseModule {}

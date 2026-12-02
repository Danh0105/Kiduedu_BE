import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryPlatformConfig } from './inventory-platform.config';
import { InventoryPlatformClient } from './platform-client';
import { InventoryPlatformLinksService } from './inventory-platform-links.service';
import { InventoryPlatformOpsService } from './inventory-platform-ops.service';
import { InventoryPlatformReadModelService } from './inventory-platform-read-model.service';
import { InventoryPlatformService } from './inventory-platform.service';
import { InventoryPlatformReconciliationService } from './inventory-platform-reconciliation.service';
import { InventoryPlatformLink } from './entities/inventory-platform-link.entity';
import { InventoryPlatformOp } from './entities/inventory-platform-op.entity';
import { InventoryPlatformOrderAllocation } from './entities/inventory-platform-order-allocation.entity';
import { WarehouseOpsService } from './warehouse-ops/warehouse-ops.service';
import {
  BatchTraceController,
  InventoryAdjustmentsController,
  InventoryDocumentsController,
  OrderTraceController,
  StocktakesController,
} from './warehouse-ops/warehouse-ops.controller';

/** Integration with the standalone Inventory Platform (../inventory-management). See .ai/features/inventory-platform-integration. */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      InventoryPlatformLink,
      InventoryPlatformOp,
      InventoryPlatformOrderAllocation,
    ]),
  ],
  controllers: [
    InventoryDocumentsController,
    InventoryAdjustmentsController,
    StocktakesController,
    BatchTraceController,
    OrderTraceController,
  ],
  providers: [
    InventoryPlatformConfig,
    InventoryPlatformClient,
    InventoryPlatformLinksService,
    InventoryPlatformOpsService,
    InventoryPlatformReadModelService,
    InventoryPlatformService,
    InventoryPlatformReconciliationService,
    WarehouseOpsService,
  ],
  exports: [
    InventoryPlatformConfig,
    InventoryPlatformService,
    InventoryPlatformLinksService,
    WarehouseOpsService,
  ],
})
export class InventoryPlatformModule {}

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
  providers: [
    InventoryPlatformConfig,
    InventoryPlatformClient,
    InventoryPlatformLinksService,
    InventoryPlatformOpsService,
    InventoryPlatformReadModelService,
    InventoryPlatformService,
    InventoryPlatformReconciliationService,
  ],
  exports: [InventoryPlatformConfig, InventoryPlatformService, InventoryPlatformLinksService],
})
export class InventoryPlatformModule {}

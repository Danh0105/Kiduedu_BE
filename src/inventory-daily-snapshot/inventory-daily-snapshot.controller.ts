import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';

import { InventoryDailySnapshotService } from './inventory-daily-snapshot.service';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Permissions('inventory.read')
@Controller('inventory-daily-snapshots')
export class InventoryDailySnapshotController {
  constructor(private readonly snapshotService: InventoryDailySnapshotService) {}

  /**
   * danh sách snapshot
   */
  @Get()
  findAll(
    @Query('date') date?: string,
    @Query('warehouseId') warehouseId?: number,
    @Query('variantId') variantId?: number,
  ) {
    if (date) {
      return this.snapshotService.findByDate(date);
    }

    if (warehouseId) {
      return this.snapshotService.findByWarehouse(Number(warehouseId));
    }

    if (variantId) {
      return this.snapshotService.findByVariant(Number(variantId));
    }

    return this.snapshotService.findAll();
  }

  /**
   * snapshot theo ngày
   */
  @Get('date/:date')
  findByDate(@Param('date') date: string) {
    return this.snapshotService.findByDate(date);
  }

  /**
   * snapshot theo kho
   */
  @Get('warehouse/:warehouseId')
  findByWarehouse(@Param('warehouseId') warehouseId: number) {
    return this.snapshotService.findByWarehouse(Number(warehouseId));
  }

  /**
   * snapshot theo sản phẩm
   */
  @Get('variant/:variantId')
  findByVariant(@Param('variantId') variantId: number) {
    return this.snapshotService.findByVariant(Number(variantId));
  }
}

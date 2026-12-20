import { Controller, Get, Param, ParseIntPipe, Query, UseGuards } from '@nestjs/common';

import { InventoryDailySnapshotService } from './inventory-daily-snapshot.service';
import { SnapshotDateParamDto, SnapshotQueryDto } from './dto/snapshot-query.dto';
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
  findAll(@Query() query: SnapshotQueryDto) {
    const { date, warehouseId, variantId } = query;
    if (date) {
      return this.snapshotService.findByDate(date);
    }

    if (warehouseId) {
      return this.snapshotService.findByWarehouse(warehouseId);
    }

    if (variantId) {
      return this.snapshotService.findByVariant(variantId);
    }

    return this.snapshotService.findAll();
  }

  /**
   * snapshot theo ngày
   */
  @Get('date/:date')
  findByDate(@Param() params: SnapshotDateParamDto) {
    return this.snapshotService.findByDate(params.date);
  }

  /**
   * snapshot theo kho
   */
  @Get('warehouse/:warehouseId')
  findByWarehouse(@Param('warehouseId', ParseIntPipe) warehouseId: number) {
    return this.snapshotService.findByWarehouse(warehouseId);
  }

  /**
   * snapshot theo sản phẩm
   */
  @Get('variant/:variantId')
  findByVariant(@Param('variantId', ParseIntPipe) variantId: number) {
    return this.snapshotService.findByVariant(variantId);
  }
}

import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';

import { InventoryTransactionService } from './inventory-transaction.service';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { InventoryPlatformService } from 'src/inventory-platform/inventory-platform.service';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Permissions('inventory.read')
@Controller('inventory-transactions')
export class InventoryTransactionController {
  constructor(
    private readonly transactionService: InventoryTransactionService,
    private readonly platform: InventoryPlatformService,
  ) {}

  /**
   * Danh sách toàn bộ transaction.
   * INVENTORY_PROVIDER=platform: lịch sử theo biến thể lấy từ sổ kho (ledger) của Inventory Platform.
   */
  @Get()
  findAll(@Query('variantId') variantId?: number, @Query('warehouseId') warehouseId?: number) {
    if (variantId) {
      if (this.platform.enabled) {
        return this.platform.history(
          Number(variantId),
          warehouseId ? Number(warehouseId) : undefined,
        );
      }
      return this.transactionService.findByVariant(
        Number(variantId),
        warehouseId ? Number(warehouseId) : undefined,
      );
    }

    if (warehouseId) {
      return this.transactionService.findByWarehouse(Number(warehouseId));
    }

    return this.transactionService.findAll();
  }

  /**
   * Lịch sử theo sản phẩm
   */
  @Get('variant/:variantId')
  findByVariant(@Param('variantId') variantId: number) {
    if (this.platform.enabled) return this.platform.history(Number(variantId));
    return this.transactionService.findByVariant(Number(variantId));
  }

  /**
   * Lịch sử theo kho
   */
  @Get('warehouse/:warehouseId')
  findByWarehouse(@Param('warehouseId') warehouseId: number) {
    return this.transactionService.findByWarehouse(Number(warehouseId));
  }

  /**
   * Chi tiết transaction
   */
  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.transactionService.findOne(Number(id));
  }
}

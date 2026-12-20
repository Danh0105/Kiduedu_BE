import { Controller, Get, Param, ParseIntPipe, Query, UseGuards } from '@nestjs/common';

import { InventoryTransactionService } from './inventory-transaction.service';
import { TransactionQueryDto } from './dto/transaction-query.dto';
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
  findAll(@Query() query: TransactionQueryDto) {
    const { variantId, warehouseId } = query;
    if (variantId) {
      if (this.platform.enabled) {
        return this.platform.history(variantId, warehouseId || undefined);
      }
      return this.transactionService.findByVariant(variantId, warehouseId || undefined);
    }

    if (warehouseId) {
      return this.transactionService.findByWarehouse(warehouseId);
    }

    return this.transactionService.findAll();
  }

  /**
   * Lịch sử theo sản phẩm
   */
  @Get('variant/:variantId')
  findByVariant(@Param('variantId', ParseIntPipe) variantId: number) {
    if (this.platform.enabled) return this.platform.history(variantId);
    return this.transactionService.findByVariant(variantId);
  }

  /**
   * Lịch sử theo kho
   */
  @Get('warehouse/:warehouseId')
  findByWarehouse(@Param('warehouseId', ParseIntPipe) warehouseId: number) {
    return this.transactionService.findByWarehouse(warehouseId);
  }

  /**
   * Chi tiết transaction
   */
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.transactionService.findOne(id);
  }
}

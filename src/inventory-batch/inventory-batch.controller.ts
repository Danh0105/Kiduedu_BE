import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Delete,
  UseGuards,
  ConflictException,
  Query,
} from '@nestjs/common';

import { InventoryBatchService } from './inventory-batch.service';
import { CreateInventoryBatchDto } from './dto/create-inventory-batch.dto';
import { UpdateInventoryBatchDto } from './dto/update-inventory-batch.dto';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { InventoryPlatformService } from 'src/inventory-platform/inventory-platform.service';
import { WarehouseOpsService } from 'src/inventory-platform/warehouse-ops/warehouse-ops.service';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('inventory-batches')
export class InventoryBatchController {
  constructor(
    private readonly service: InventoryBatchService,
    private readonly platform: InventoryPlatformService,
    private readonly warehouseOps: WarehouseOpsService,
  ) {}

  /** With INVENTORY_PROVIDER=platform, lots are created by receipts on the platform; legacy lots are read-only. */
  private assertWritable() {
    if (this.platform.enabled) {
      throw new ConflictException({
        statusCode: 409,
        code: 'INVENTORY_READ_ONLY',
        message: 'Lô hàng do hệ thống kho quản lý (tạo qua phiếu nhập), không sửa trực tiếp',
      });
    }
  }

  @Post()
  @Permissions('inventory.create')
  create(@Body() dto: CreateInventoryBatchDto) {
    this.assertWritable();
    return this.service.create(dto);
  }

  @Get()
  @Permissions('inventory.read')
  findAll() {
    return this.service.findAll();
  }

  /** Tìm lô theo số lô / tên sản phẩm (truy xuất). Khai báo trước ':id'. */
  @Get('search')
  @Permissions('inventory.read')
  search(@Query('q') q: string) {
    return this.warehouseOps.searchBatches(q);
  }

  @Get(':id')
  @Permissions('inventory.read')
  findOne(@Param('id') id: string) {
    return this.service.findOne(+id);
  }

  @Patch(':id')
  @Permissions('inventory.create')
  update(@Param('id') id: string, @Body() dto: UpdateInventoryBatchDto) {
    this.assertWritable();
    return this.service.update(+id, dto);
  }

  @Delete(':id')
  @Permissions('inventory.create')
  remove(@Param('id') id: string) {
    this.assertWritable();
    return this.service.remove(+id);
  }

  // 🔥 API cho FIFO
  @Get('variant/:variantId')
  @Permissions('inventory.read')
  getByVariant(@Param('variantId') variantId: string) {
    if (this.platform.enabled) return this.platform.availableBatches(+variantId);
    return this.service.getAvailableBatches(+variantId);
  }
}

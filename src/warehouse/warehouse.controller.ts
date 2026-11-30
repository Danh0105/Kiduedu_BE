import { Controller, Get, Post, Body, Param, Patch, Delete, UseGuards } from '@nestjs/common';

import { WarehouseService } from './warehouse.service';
import { Warehouse } from './warehouse.entity';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('warehouses')
export class WarehouseController {
  constructor(private readonly warehouseService: WarehouseService) {}

  @Post()
  @Permissions('inventory.create')
  create(@Body() data: Partial<Warehouse>) {
    return this.warehouseService.create(data);
  }

  @Get()
  @Permissions('inventory.read')
  findAll() {
    return this.warehouseService.findAll();
  }

  @Get(':id')
  @Permissions('inventory.read')
  findOne(@Param('id') id: number) {
    return this.warehouseService.findOne(id);
  }

  @Patch(':id')
  @Permissions('inventory.create')
  update(@Param('id') id: number, @Body() data: Partial<Warehouse>) {
    return this.warehouseService.update(id, data);
  }

  @Delete(':id')
  @Permissions('inventory.create')
  remove(@Param('id') id: number) {
    return this.warehouseService.remove(id);
  }
}

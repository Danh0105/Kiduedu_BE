import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Patch,
  Delete,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';

import { WarehouseService } from './warehouse.service';
import { WarehouseOverviewService } from './warehouse-overview.service';
import { CreateWarehouseDto, OverviewQueryDto, UpdateWarehouseDto } from './dto/warehouse.dto';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('warehouses')
export class WarehouseController {
  constructor(
    private readonly warehouseService: WarehouseService,
    private readonly overviewService: WarehouseOverviewService,
  ) {}

  @Post()
  @Permissions('inventory.create')
  create(@Body() data: CreateWarehouseDto) {
    return this.warehouseService.create(data);
  }

  @Get()
  @Permissions('inventory.read')
  findAll() {
    return this.warehouseService.findAll();
  }

  /** Tổng quan kho: số dư, biến động, cảnh báo. Khai báo trước ':id'. */
  @Get('overview')
  @Permissions('inventory.read')
  overview(@Query() q: OverviewQueryDto) {
    return this.overviewService.overview(q);
  }

  @Get(':id')
  @Permissions('inventory.read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.warehouseService.findOne(id);
  }

  @Patch(':id')
  @Permissions('inventory.create')
  update(@Param('id', ParseIntPipe) id: number, @Body() data: UpdateWarehouseDto) {
    return this.warehouseService.update(id, data);
  }

  @Delete(':id')
  @Permissions('inventory.create')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.warehouseService.remove(id);
  }
}

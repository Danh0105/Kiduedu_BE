import {
    Controller,
    Get,
    Post,
    Body,
    Param,
    Patch,
    Delete,
} from '@nestjs/common';

import { WarehouseService } from './warehouse.service';
import { Warehouse } from './warehouse.entity';

@Controller('warehouses')
export class WarehouseController {
    constructor(private readonly warehouseService: WarehouseService) { }

    @Post()
    create(@Body() data: Partial<Warehouse>) {
        return this.warehouseService.create(data);
    }

    @Get()
    findAll() {
        return this.warehouseService.findAll();
    }

    @Get(':id')
    findOne(@Param('id') id: number) {
        return this.warehouseService.findOne(id);
    }

    @Patch(':id')
    update(@Param('id') id: number, @Body() data: Partial<Warehouse>) {
        return this.warehouseService.update(id, data);
    }

    @Delete(':id')
    remove(@Param('id') id: number) {
        return this.warehouseService.remove(id);
    }
}
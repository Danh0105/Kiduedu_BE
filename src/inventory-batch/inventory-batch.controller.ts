import {
    Controller,
    Get,
    Post,
    Body,
    Param,
    Patch,
    Delete,
} from '@nestjs/common';

import { InventoryBatchService } from './inventory-batch.service';
import { CreateInventoryBatchDto } from './dto/create-inventory-batch.dto';
import { UpdateInventoryBatchDto } from './dto/update-inventory-batch.dto';

@Controller('inventory-batches')
export class InventoryBatchController {
    constructor(private readonly service: InventoryBatchService) { }

    @Post()
    create(@Body() dto: CreateInventoryBatchDto) {
        return this.service.create(dto);
    }

    @Get()
    findAll() {
        return this.service.findAll();
    }

    @Get(':id')
    findOne(@Param('id') id: string) {
        return this.service.findOne(+id);
    }

    @Patch(':id')
    update(
        @Param('id') id: string,
        @Body() dto: UpdateInventoryBatchDto,
    ) {
        return this.service.update(+id, dto);
    }

    @Delete(':id')
    remove(@Param('id') id: string) {
        return this.service.remove(+id);
    }

    // 🔥 API cho FIFO
    @Get('variant/:variantId')
    getByVariant(@Param('variantId') variantId: string) {
        return this.service.getAvailableBatches(+variantId);
    }
}
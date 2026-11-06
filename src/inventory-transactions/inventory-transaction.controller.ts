import {
    Controller,
    Get,
    Param,
    Query,
} from '@nestjs/common';

import { InventoryTransactionService } from './inventory-transaction.service';

@Controller('inventory-transactions')
export class InventoryTransactionController {

    constructor(
        private readonly transactionService: InventoryTransactionService,
    ) { }

    /**
     * Danh sách toàn bộ transaction
     */
    @Get()
    findAll(
        @Query('variantId') variantId?: number,
        @Query('warehouseId') warehouseId?: number,
    ) {

        if (variantId) {
            return this.transactionService.findByVariant(Number(variantId));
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
    findByVariant(
        @Param('variantId') variantId: number,
    ) {

        return this.transactionService.findByVariant(Number(variantId));
    }

    /**
     * Lịch sử theo kho
     */
    @Get('warehouse/:warehouseId')
    findByWarehouse(
        @Param('warehouseId') warehouseId: number,
    ) {

        return this.transactionService.findByWarehouse(Number(warehouseId));
    }

    /**
     * Chi tiết transaction
     */
    @Get(':id')
    findOne(
        @Param('id') id: number,
    ) {

        return this.transactionService.findOne(Number(id));
    }

}
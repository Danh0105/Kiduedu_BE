import { Controller, Post, Body, Get, Param, Query, ParseIntPipe } from '@nestjs/common';

import { InventoryReceiptService } from './inventory-receipt.service';
import { CreateReceiptDto } from './dto/create-receipt.dto';
import { ReceiptQueryDto } from './dto/receipt-query.dto';

@Controller('inventory-receipts')
export class InventoryReceiptController {
  constructor(private readonly receiptService: InventoryReceiptService) {}

  @Post()
  create(@Body() dto: CreateReceiptDto) {
    return this.receiptService.createReceipt(dto);
  }

  @Get()
  findAll(@Query() query: ReceiptQueryDto) {
    return this.receiptService.findAll(query);
  }

  // ✅ GET ONE
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.receiptService.findOne(id);
  }
}

import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  Query,
  ParseIntPipe,
  UseGuards,
  Headers,
  Req,
} from '@nestjs/common';

import { InventoryReceiptService } from './inventory-receipt.service';
import { CreateReceiptDto } from './dto/create-receipt.dto';
import { ReceiptQueryDto } from './dto/receipt-query.dto';
import type { AuthRequest } from 'src/common/auth/auth-request';
import { actorId } from 'src/common/auth/ownership';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('inventory-receipts')
export class InventoryReceiptController {
  constructor(private readonly receiptService: InventoryReceiptService) {}

  @Post()
  @Permissions('inventory.create')
  create(
    @Body() dto: CreateReceiptDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.receiptService.createReceipt(dto, idempotencyKey, actorId(req.user));
  }

  @Get()
  @Permissions('inventory.read')
  findAll(@Query() query: ReceiptQueryDto) {
    return this.receiptService.findAll(query);
  }

  // ✅ GET ONE
  @Get(':id')
  @Permissions('inventory.read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.receiptService.findOne(id);
  }
}

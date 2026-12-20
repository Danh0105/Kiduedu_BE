import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  ParseIntPipe,
  Req,
  UseGuards,
  Headers,
} from '@nestjs/common';

import { InventoryTransferService } from './inventory-transfer.service';
import { CreateTransferDto } from './dto/create-transfer.dto';
import { ReceiveTransferDto } from './dto/receive-transfer.dto';
import type { AuthRequest } from 'src/common/auth/auth-request';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('inventory-transfers')
export class InventoryTransferController {
  constructor(private readonly transferService: InventoryTransferService) {}

  @Post()
  @Permissions('inventory.create')
  createTransfer(
    @Body() dto: CreateTransferDto,
    @Req() req: AuthRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.transferService.createTransfer(dto, Number(req.user.user_id), idempotencyKey);
  }

  @Get()
  @Permissions('inventory.read')
  findAll() {
    return this.transferService.findAll();
  }

  @Get(':id')
  @Permissions('inventory.read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.transferService.findOne(id);
  }

  @Post('receive')
  @Permissions('inventory.create')
  receiveTransfer(@Body() dto: ReceiveTransferDto, @Req() req: AuthRequest) {
    return this.transferService.receiveTransfer(dto.transferCode, req.user);
  }
}

import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  DefaultValuePipe,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { InventoryIssueService } from './inventory-issue.service';
import { CreateIssueDto } from './dto/create-issue.dto';

@Controller('inventory-issues')
export class InventoryIssueController {
  constructor(private readonly service: InventoryIssueService) {}

  // Idempotent create: supply Idempotency-Key header to make retries safe.
  // 409 = trùng idempotency key HOẶC tồn kho không đủ (check chi tiết trong body lỗi).
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateIssueDto, @Headers('idempotency-key') idempotencyKey?: string) {
    return this.service.create(dto, idempotencyKey);
  }

  @Get()
  findAll(@Query('warehouseId', new DefaultValuePipe(0), ParseIntPipe) warehouseId: number) {
    return this.service.findAll(warehouseId);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }
}

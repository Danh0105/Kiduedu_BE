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
  findAll() {
    return this.service.findAll();
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }
}

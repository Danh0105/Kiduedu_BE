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
  Req,
  UseGuards,
} from '@nestjs/common';
import { InventoryIssueService } from './inventory-issue.service';
import { CreateIssueDto } from './dto/create-issue.dto';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('inventory-issues')
export class InventoryIssueController {
  constructor(private readonly service: InventoryIssueService) {}

  // Idempotent create: supply Idempotency-Key header to make retries safe.
  // 409 = trùng idempotency key HOẶC tồn kho không đủ (check chi tiết trong body lỗi).
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Permissions('inventory.create')
  async create(
    @Body() dto: CreateIssueDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: any,
  ) {
    return this.service.create(dto, idempotencyKey, req.user?.user_id ?? null);
  }

  @Get()
  @Permissions('inventory.read')
  findAll(@Query('warehouseId', new DefaultValuePipe(0), ParseIntPipe) warehouseId: number) {
    return this.service.findAll(warehouseId);
  }

  @Get(':id')
  @Permissions('inventory.read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }
}

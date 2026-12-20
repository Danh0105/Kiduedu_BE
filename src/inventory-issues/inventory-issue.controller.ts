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
  Req,
  UseGuards,
} from '@nestjs/common';
import { InventoryIssueService } from './inventory-issue.service';
import { CreateIssueDto } from './dto/create-issue.dto';
import { IssueQueryDto } from './dto/issue-query.dto';
import type { AuthRequest } from 'src/common/auth/auth-request';
import { actorId } from 'src/common/auth/ownership';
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
    @Req() req: AuthRequest,
  ) {
    return this.service.create(dto, idempotencyKey, actorId(req.user));
  }

  @Get()
  @Permissions('inventory.read')
  findAll(@Query() query: IssueQueryDto) {
    return this.service.findAll(query.warehouseId ?? 0);
  }

  @Get(':id')
  @Permissions('inventory.read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }
}

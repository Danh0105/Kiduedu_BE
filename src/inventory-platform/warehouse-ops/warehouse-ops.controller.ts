import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import type { AuthRequest, MaybeAuthRequest } from 'src/common/auth/auth-request';
import { OpActor, WarehouseOpsService } from './warehouse-ops.service';
import {
  CreateAdjustmentDto,
  CreateStocktakeDto,
  ListDocumentsQueryDto,
  ListStocktakesQueryDto,
  NextNumberQueryDto,
  ReverseDocumentDto,
  SetBatchStatusDto,
  StocktakeCancelDto,
  StocktakeCompleteDto,
  StocktakeCountsDto,
} from './dto/warehouse-ops.dto';

export const opActor = (req: AuthRequest | MaybeAuthRequest): OpActor => {
  const id = Number(req?.user?.user_id);
  const permissions = req?.user?.permissions;
  return {
    id: Number.isInteger(id) && id > 0 ? id : null,
    permissions: Array.isArray(permissions) ? permissions : [],
  };
};

const uuid = new ParseUUIDPipe();

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('inventory-documents')
export class InventoryDocumentsController {
  constructor(private readonly ops: WarehouseOpsService) {}

  @Get()
  @Permissions('inventory.read')
  list(@Query() q: ListDocumentsQueryDto) {
    return this.ops.listDocuments({
      type: q.type,
      warehouseId: q.warehouseId,
      from: q.from,
      to: q.to,
      cursor: q.cursor,
      limit: q.limit,
    });
  }

  /** Số phiếu dự kiến: ?kind=receipt|issue|transfer → { code } (khai báo trước ':id'). */
  @Get('next-number')
  @Permissions('inventory.read')
  nextNumber(@Query() q: NextNumberQueryDto) {
    return this.ops.nextNumber(q.kind);
  }

  @Get(':id')
  @Permissions('inventory.read')
  get(@Param('id', uuid) id: string) {
    return this.ops.getDocument(id);
  }

  @Post(':id/reverse')
  @Permissions('inventory.reverse')
  reverse(
    @Param('id', uuid) id: string,
    @Body() body: ReverseDocumentDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.ops.reverseDocument(id, body ?? {}, opActor(req), key);
  }
}

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('inventory-adjustments')
export class InventoryAdjustmentsController {
  constructor(private readonly ops: WarehouseOpsService) {}

  @Post()
  @Permissions('inventory.create')
  create(
    @Body() body: CreateAdjustmentDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.ops.createAdjustment(
      {
        warehouseId: body.warehouseId,
        reasonCode: body.reasonCode,
        note: body.note,
        items: body.items.map((i) => ({
          variantId: i.variantId,
          direction: i.direction,
          quantity: i.quantity,
          batchId: i.batchId || undefined,
          unitCost: i.unitCost,
        })),
      },
      opActor(req),
      key,
    );
  }
}

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('stocktakes')
export class StocktakesController {
  constructor(private readonly ops: WarehouseOpsService) {}

  @Post()
  @Permissions('inventory.stocktake')
  create(
    @Body() body: CreateStocktakeDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.ops.createStocktake(
      {
        warehouseId: body.warehouseId,
        productDetailIds: body.productDetailIds,
        freeze: body.freeze,
        note: body.note,
      },
      opActor(req),
      key,
    );
  }

  @Get()
  @Permissions('inventory.read')
  list(@Query() q: ListStocktakesQueryDto) {
    return this.ops.listStocktakes({
      warehouseId: q.warehouseId,
      status: q.status,
      cursor: q.cursor,
    });
  }

  @Get(':id')
  @Permissions('inventory.read')
  get(@Param('id', uuid) id: string, @Req() req: AuthRequest) {
    return this.ops.getStocktake(id, opActor(req));
  }

  @Post(':id/start')
  @Permissions('inventory.stocktake')
  start(
    @Param('id', uuid) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.ops.stocktakeAction(id, 'start', {}, opActor(req), key);
  }

  @Post(':id/counts')
  @Permissions('inventory.stocktake')
  counts(
    @Param('id', uuid) id: string,
    @Body() body: StocktakeCountsDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.ops.stocktakeAction(id, 'counts', body, opActor(req), key);
  }

  @Post(':id/submit')
  @Permissions('inventory.stocktake')
  submit(
    @Param('id', uuid) id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.ops.stocktakeAction(id, 'submit', {}, opActor(req), key);
  }

  @Post(':id/complete')
  @Permissions('inventory.stocktake.approve')
  complete(
    @Param('id', uuid) id: string,
    @Body() body: StocktakeCompleteDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.ops.stocktakeAction(id, 'complete', body, opActor(req), key);
  }

  @Post(':id/cancel')
  @Permissions('inventory.stocktake.approve')
  cancel(
    @Param('id', uuid) id: string,
    @Body() body: StocktakeCancelDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.ops.stocktakeAction(id, 'cancel', body, opActor(req), key);
  }
}

/** /inventory-batches/:id/trace|status (GET search nằm ở InventoryBatchController, trước route ':id'). */
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('inventory-batches')
export class BatchTraceController {
  constructor(private readonly ops: WarehouseOpsService) {}

  @Get(':id/trace')
  @Permissions('inventory.read')
  trace(@Param('id', uuid) id: string) {
    return this.ops.traceBatch(id);
  }

  @Patch(':id/status')
  @Permissions('inventory.recall')
  status(
    @Param('id', uuid) id: string,
    @Body() body: SetBatchStatusDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.ops.setBatchStatus(id, body ?? {}, opActor(req), key);
  }
}

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('orders')
export class OrderTraceController {
  constructor(private readonly ops: WarehouseOpsService) {}

  @Get(':id/trace')
  @Permissions('inventory.read')
  trace(@Param('id', ParseIntPipe) id: number) {
    return this.ops.traceOrder(id);
  }
}

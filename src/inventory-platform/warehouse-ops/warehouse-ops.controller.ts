import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { OpActor, WarehouseOpsService } from './warehouse-ops.service';

export const opActor = (req: any): OpActor => {
  const id = Number(req?.user?.user_id);
  return {
    id: Number.isInteger(id) && id > 0 ? id : null,
    permissions: Array.isArray(req?.user?.permissions) ? req.user.permissions : [],
  };
};

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('inventory-documents')
export class InventoryDocumentsController {
  constructor(private readonly ops: WarehouseOpsService) {}

  @Get()
  @Permissions('inventory.read')
  list(@Query() q: any) {
    return this.ops.listDocuments({
      type: q.type,
      warehouseId: q.warehouseId ? Number(q.warehouseId) : undefined,
      from: q.from,
      to: q.to,
      cursor: q.cursor,
      limit: q.limit ? Number(q.limit) : undefined,
    });
  }

  /** Số phiếu dự kiến: ?kind=receipt|issue|transfer → { code } (khai báo trước ':id'). */
  @Get('next-number')
  @Permissions('inventory.read')
  nextNumber(@Query('kind') kind: string) {
    return this.ops.nextNumber(kind);
  }

  @Get(':id')
  @Permissions('inventory.read')
  get(@Param('id') id: string) {
    return this.ops.getDocument(id);
  }

  @Post(':id/reverse')
  @Permissions('inventory.reverse')
  reverse(
    @Param('id') id: string,
    @Body() body: any,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: any,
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
  create(@Body() body: any, @Headers('idempotency-key') key: string | undefined, @Req() req: any) {
    return this.ops.createAdjustment(
      {
        warehouseId: Number(body?.warehouseId),
        reasonCode: String(body?.reasonCode ?? ''),
        note: body?.note,
        items: (Array.isArray(body?.items) ? body.items : []).map((i: any) => ({
          variantId: Number(i?.variantId),
          direction: i?.direction,
          quantity: Number(i?.quantity),
          batchId: i?.batchId || undefined,
          unitCost: i?.unitCost == null || i.unitCost === '' ? undefined : Number(i.unitCost),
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
  create(@Body() body: any, @Headers('idempotency-key') key: string | undefined, @Req() req: any) {
    return this.ops.createStocktake(
      {
        warehouseId: Number(body?.warehouseId),
        productDetailIds: Array.isArray(body?.productDetailIds) ? body.productDetailIds : undefined,
        freeze: body?.freeze,
        note: body?.note,
      },
      opActor(req),
      key,
    );
  }

  @Get()
  @Permissions('inventory.read')
  list(@Query() q: any) {
    return this.ops.listStocktakes({
      warehouseId: q.warehouseId ? Number(q.warehouseId) : undefined,
      status: q.status,
      cursor: q.cursor,
    });
  }

  @Get(':id')
  @Permissions('inventory.read')
  get(@Param('id') id: string, @Req() req: any) {
    return this.ops.getStocktake(id, opActor(req));
  }

  @Post(':id/start')
  @Permissions('inventory.stocktake')
  start(
    @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: any,
  ) {
    return this.ops.stocktakeAction(id, 'start', {}, opActor(req), key);
  }

  @Post(':id/counts')
  @Permissions('inventory.stocktake')
  counts(
    @Param('id') id: string,
    @Body() body: any,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: any,
  ) {
    return this.ops.stocktakeAction(id, 'counts', body, opActor(req), key);
  }

  @Post(':id/submit')
  @Permissions('inventory.stocktake')
  submit(
    @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: any,
  ) {
    return this.ops.stocktakeAction(id, 'submit', {}, opActor(req), key);
  }

  @Post(':id/complete')
  @Permissions('inventory.stocktake.approve')
  complete(
    @Param('id') id: string,
    @Body() body: any,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: any,
  ) {
    return this.ops.stocktakeAction(id, 'complete', body, opActor(req), key);
  }

  @Post(':id/cancel')
  @Permissions('inventory.stocktake.approve')
  cancel(
    @Param('id') id: string,
    @Body() body: any,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: any,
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
  trace(@Param('id') id: string) {
    return this.ops.traceBatch(id);
  }

  @Patch(':id/status')
  @Permissions('inventory.recall')
  status(
    @Param('id') id: string,
    @Body() body: any,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: any,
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

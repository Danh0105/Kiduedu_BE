import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { InventoryPlatformConfig } from './inventory-platform.config';
import { InventoryPlatformClient } from './platform-client';
import {
  InventoryPlatformLinksService,
  variantExternalId,
} from './inventory-platform-links.service';
import { InventoryPlatformOpsService, payloadHash } from './inventory-platform-ops.service';
import {
  InventoryPlatformReadModelService,
  StockKey,
} from './inventory-platform-read-model.service';
import { InventoryPlatformOp } from './entities/inventory-platform-op.entity';
import { insufficientStock, InsufficientLine, inventoryPending } from './platform-errors';
import {
  buildHistory,
  money,
  PlatformMovement,
  qty,
  weightedCostByLine,
} from './inventory-platform.mappers';
import { InventoryReceipt } from '../inventory-receipt/entities/inventory-receipt.entity';
import { InventoryReceiptItem } from '../inventory-receipt/entities/inventory-receipt-item.entity';
import { InventoryIssue } from '../inventory-issues/entities/inventory-issue.entity';
import { InventoryIssueItem } from '../inventory-issues/entities/inventory-issue-item.entity';
import { InventoryTransfer } from '../inventory-transfer/entities/inventory-transfer.entity';
import { InventoryTransferItem } from '../inventory-transfer/entities/inventory-transfer-item.entity';
import { InventoryPlatformOrderAllocation } from './entities/inventory-platform-order-allocation.entity';
import { DocumentNumberService } from '../common/document-number/document-number.service';
import { OrderRealtimeSubscriber } from 'src/realtime/order-realtime.subscriber';
import {
  describeIssue,
  describeReceipt,
  describeTransfer,
  orderCode,
} from '../common/document-number/document-rules';

export interface Actor {
  id?: number | string | null;
}

interface LineCtx {
  /** platform item uuid -> local variant id */
  items: Record<string, number>;
  /** platform warehouse uuid -> local warehouse id */
  warehouses: Record<string, number>;
}

const supplierCode = (supplierId?: number | null) =>
  supplierId ? `KD-SUP-${supplierId}` : undefined;

/**
 * Inventory Platform write/read paths used by the legacy services when INVENTORY_PROVIDER=platform.
 * Every write goes through InventoryPlatformOpsService (journal + idempotency + roll-forward).
 */
@Injectable()
export class InventoryPlatformService implements OnModuleInit {
  private readonly logger = new Logger(InventoryPlatformService.name);

  constructor(
    readonly cfg: InventoryPlatformConfig,
    private readonly dataSource: DataSource,
    private readonly client: InventoryPlatformClient,
    private readonly links: InventoryPlatformLinksService,
    private readonly ops: InventoryPlatformOpsService,
    private readonly readModel: InventoryPlatformReadModelService,
    private readonly docNumbers: DocumentNumberService,
    private readonly orderEvents: OrderRealtimeSubscriber,
  ) {}

  get enabled() {
    return this.cfg.enabled;
  }

  onModuleInit() {
    const refresh = async (op: InventoryPlatformOp) => {
      const keys = (op.context?.stockKeys as StockKey[] | undefined) ?? [];
      if (keys.length) await this.readModel.refresh(keys);
    };
    const resolveLine =
      (ctx: LineCtx) =>
      (l: Record<string, unknown>): InsufficientLine => ({
        variantId: ctx.items?.[String(l.itemId)] ?? null,
        warehouseId: ctx.warehouses?.[String(l.warehouseId)] ?? null,
        requested: Number(l.requested),
        available: Number(l.available),
      });
    this.ops.register('receipt', {
      finalize: async (m, op, res) => {
        const itemIds = (op.context.receiptItemIds as string[]) ?? [];
        const costs = (op.context.unitCosts as (number | null)[]) ?? [];
        for (const mv of (res?.movements ?? []) as PlatformMovement[]) {
          const idx = (mv.lineNo ?? 0) - 1;
          if (mv.batchId && idx >= 0) {
            await this.links.saveBatch(m, mv.batchId, costs[idx] ?? null, {
              receiptItemId: itemIds[idx] ?? null,
            });
          }
        }
        return { receiptId: Number(op.localRef), documentNo: res?.document?.documentNo ?? null };
      },
      reject: async (m, op) => {
        await m.delete(InventoryReceiptItem, { receiptId: Number(op.localRef) });
        await m.delete(InventoryReceipt, { receiptId: Number(op.localRef) });
      },
      afterCommit: refresh,
    });
    this.ops.register('issue', {
      finalize: async (_m, op, res) => ({
        issueId: Number(op.localRef),
        documentNo: res?.document?.documentNo ?? null,
      }),
      reject: async (m, op) => {
        await m.delete(InventoryIssueItem, { issueId: Number(op.localRef) });
        await m.delete(InventoryIssue, { issueId: Number(op.localRef) });
      },
      afterCommit: refresh,
    });
    this.ops.register('transfer', {
      finalize: async (m, op, res) => {
        const transferId = Number(op.localRef);
        await m.update(InventoryTransfer, { transferId }, {
          status: 'RECEIVED',
          receivedAt: new Date(res?.document?.postedAt ?? Date.now()),
          receivedById: (op.context.actorId as number | null) ?? null,
        } as Partial<InventoryTransfer>);
        return { transferId, documentNo: res?.document?.documentNo ?? null };
      },
      reject: async (m, op) => {
        await m.delete(InventoryTransferItem, { transferId: Number(op.localRef) });
        await m.delete(InventoryTransfer, { transferId: Number(op.localRef) });
      },
      afterCommit: refresh,
    });
    this.ops.register('order_ship', {
      finalize: async (m, op, res) => {
        const orderId = Number(op.localRef);
        const [order] = await m.query('SELECT status FROM orders WHERE order_id = $1 FOR UPDATE', [
          orderId,
        ]);
        if (!order) throw new NotFoundException('Order not found');
        if (order.status === 'Confirmed') {
          await m.query(`UPDATE orders SET status = 'Shipping' WHERE order_id = $1`, [orderId]);
          await this.orderEvents.queueStatus(m, orderId);
        }
        const lineVariants = (op.context.lineVariants as number[]) ?? [];
        const movements = (res?.movements ?? []) as PlatformMovement[];
        const costs = await this.links.batchCosts(
          movements.map((mv) => mv.batchId ?? '').filter(Boolean),
        );
        const byLine = weightedCostByLine(movements, (b) => costs.get(b));
        const perVariant = new Map<number, { qty: number; cost: number; known: boolean }>();
        for (const mv of movements) {
          const v = lineVariants[(mv.lineNo ?? 0) - 1];
          const c = byLine.get(mv.lineNo ?? 0);
          if (v == null) continue;
          const cur = perVariant.get(v) ?? { qty: 0, cost: 0, known: true };
          const q = Math.abs(Number(mv.quantity));
          cur.qty += q;
          if (c == null) cur.known = false;
          else cur.cost += c * q;
          perVariant.set(v, cur);
        }
        for (const [variantId, v] of perVariant) {
          if (!v.known || !v.qty) continue;
          await m.query(
            'UPDATE order_items SET cost_price = $1 WHERE order_id = $2 AND product_detail_id = $3',
            [Math.round((v.cost / v.qty) * 100) / 100, orderId, variantId],
          );
        }
        return { orderId, status: 'Shipping', documentNo: res?.document?.documentNo ?? null };
      },
      afterCommit: refresh,
    });
    this.ops.register('order_return', {
      finalize: async (m, op, res) => {
        const orderId = Number(op.localRef);
        const [order] = await m.query('SELECT status FROM orders WHERE order_id = $1 FOR UPDATE', [
          orderId,
        ]);
        if (order && order.status === 'Confirmed') {
          await m.query(`UPDATE orders SET status = 'Cancelled' WHERE order_id = $1`, [orderId]);
          await this.orderEvents.queueStatus(m, orderId);
        }
        await m.delete(InventoryPlatformOrderAllocation, { orderId });
        return { orderId, status: 'Cancelled', documentNo: res?.document?.documentNo ?? null };
      },
      afterCommit: refresh,
    });
    // INSUFFICIENT_STOCK lines are resolved from the op context of the current dispatch.
    this.resolveLineFactory = resolveLine;
  }

  private resolveLineFactory: (ctx: LineCtx) => (l: Record<string, unknown>) => InsufficientLine =
    () => (l) => ({
      variantId: null,
      warehouseId: null,
      requested: Number(l.requested),
      available: Number(l.available),
    });

  // ============================================================ warehouses
  async onWarehouseCreated(warehouseId: number) {
    await this.links.ensureWarehouse(warehouseId);
  }

  async onWarehouseUpdated(warehouseId: number, name?: string) {
    const platformId = await this.links.ensureWarehouse(warehouseId);
    if (!name) return;
    const current = await this.client.get<{ version: number; name: string }>(
      `/v1/warehouses/${platformId}`,
    );
    if (current.name === name) return;
    await this.client.patch(
      `/v1/warehouses/${platformId}`,
      { version: current.version, name: name.slice(0, 255) },
      {
        idempotencyKey: `kido-warehouse-${warehouseId}-rename-v${current.version}`,
      },
    );
  }

  /** Archive on the platform before the local row is deleted; refuses when stock remains. */
  async beforeWarehouseRemoved(warehouseId: number) {
    const platformId = await this.links.ensureWarehouse(warehouseId);
    const bal = await this.client.get<{ totals?: { onHand?: string } }>('/v1/stock/balances', {
      warehouseId: platformId,
      limit: 1,
    });
    if (Number(bal.totals?.onHand ?? 0) !== 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'WAREHOUSE_HAS_STOCK',
        message: 'Kho còn tồn, không thể xóa',
      });
    }
    const current = await this.client.get<{ version: number; status: string }>(
      `/v1/warehouses/${platformId}`,
    );
    if (current.status !== 'ARCHIVED') {
      await this.client.patch(
        `/v1/warehouses/${platformId}`,
        { version: current.version, status: 'ARCHIVED' },
        {
          idempotencyKey: `kido-warehouse-${warehouseId}-archive-v${current.version}`,
        },
      );
    }
  }

  // ============================================================ receipts (phiếu nhập)
  async createReceipt(
    dto: {
      warehouseId: number;
      supplierId?: number;
      note?: string;
      receiptCode?: string;
      reasonCode?: string;
      referenceType?: string;
      referenceNo?: string;
      items: {
        variantId: number;
        quantity: number;
        unitCost: number;
        batchNumber?: string;
        manufacturedOn?: string;
        expiresOn?: string;
      }[];
    },
    idempotencyKey: string | undefined,
    actor: Actor,
  ) {
    const key = `kido-receipt-${idempotencyKey ?? randomUUID()}`;
    const requestHash = payloadHash(dto);
    const reasonCode = dto.reasonCode || 'PURCHASE';
    if (reasonCode === 'PURCHASE' && !dto.supplierId)
      throw new BadRequestException('Nhập hàng từ nhà cung cấp: hãy chọn nhà cung cấp.');
    if (
      reasonCode === 'CUSTOMER_RETURN' &&
      (dto.referenceType !== 'ORDER' || !dto.referenceNo?.trim())
    )
      throw new BadRequestException('Nhập hàng khách trả lại: hãy nhập mã đơn hàng tham chiếu.');
    const ref = await this.docNumbers.normalizeReference(dto.referenceType, dto.referenceNo);
    const [supplier] = dto.supplierId
      ? await this.dataSource.query('SELECT supplier_name FROM suppliers WHERE supplier_id = $1', [
          dto.supplierId,
        ])
      : [];
    if (dto.supplierId && !supplier) throw new BadRequestException('Nhà cung cấp không tồn tại.');
    const note =
      dto.note?.trim() ||
      describeReceipt({ reasonCode, supplierName: supplier?.supplier_name, ...ref });
    const items = [...dto.items].sort((a, b) => a.variantId - b.variantId);
    const ctx = await this.lineContext(
      dto.warehouseId,
      items.map((i) => i.variantId),
    );
    const replay = await this.replayIfExists(key, requestHash);
    if (replay) return this.loadReceipt(Number(replay.localRef));

    const opId = await this.inTx(key, requestHash, async (m) => {
      const receipt = await m.save(
        m.create(InventoryReceipt, {
          receiptCode: await this.docNumbers.next('receipt', m),
          warehouseId: dto.warehouseId,
          supplierId: dto.supplierId ?? null,
          reasonCode,
          referenceType: ref.referenceType,
          referenceNo: ref.referenceNo,
          note,
          receiptDate: new Date(),
          type: 'import',
          totalAmount: 0,
        }),
      );
      const saved: InventoryReceiptItem[] = [];
      let total = 0;
      for (const it of items) {
        const lineTotal = it.quantity * it.unitCost;
        total += lineTotal;
        saved.push(
          await m.save(
            m.create(InventoryReceiptItem, {
              receiptId: receipt.receiptId,
              variantId: it.variantId,
              quantity: it.quantity,
              unitCost: it.unitCost,
              lineTotal,
            }),
          ),
        );
      }
      receipt.totalAmount = total;
      await m.save(receipt);
      const { op } = await this.ops.begin(m, {
        key,
        kind: 'receipt',
        localRef: receipt.receiptId,
        method: 'POST',
        path: '/v1/stock/imports',
        payload: {
          type: reasonCode === 'CUSTOMER_RETURN' ? 'CUSTOMER_RETURN' : 'RECEIPT',
          warehouseId: ctx.platformWarehouseId,
          reasonCode,
          ...(supplierCode(dto.supplierId) ? { supplierCode: supplierCode(dto.supplierId) } : {}),
          externalRef: { type: 'kido_receipt', id: String(receipt.receiptId) },
          note: `${receipt.receiptCode} · ${note}`.slice(0, 2000),
          lines: saved.map((it, idx) => ({
            externalProductId: variantExternalId(Number(it.variantId)),
            quantity: qty(it.quantity),
            ...(money(it.unitCost) !== undefined ? { unitCost: money(it.unitCost) } : {}),
            batch: {
              batchNumber: items[idx].batchNumber?.trim() || `RI-${it.itemId}`,
              ...(items[idx].manufacturedOn ? { manufacturedOn: items[idx].manufacturedOn } : {}),
              ...(items[idx].expiresOn ? { expiresOn: items[idx].expiresOn } : {}),
            },
          })),
        },
        context: {
          requestHash,
          actorId: actor.id ?? null,
          receiptItemIds: saved.map((s) => String(s.itemId)),
          unitCosts: saved.map((s) => Number(s.unitCost)),
          stockKeys: items.map((i) => ({ variantId: i.variantId, warehouseId: dto.warehouseId })),
          ...ctx.lineCtx,
        },
      });
      return op.id;
    });
    if (opId) await this.dispatch(opId, ctx.lineCtx);
    return this.loadReceipt(Number((await this.ops.findByKey(key))!.localRef));
  }

  private loadReceipt(receiptId: number) {
    return this.dataSource
      .getRepository(InventoryReceipt)
      .findOne({ where: { receiptId }, relations: { items: true } });
  }

  // ============================================================ issues (phiếu xuất)
  async createIssue(
    dto: {
      warehouseId: number;
      note?: string;
      issueType?: 'ISSUE' | 'DISPOSAL' | 'SUPPLIER_RETURN';
      referenceType?: string;
      referenceNo?: string;
      items: { variantId: number; quantity: number; batchId?: string }[];
    },
    idempotencyKey: string | undefined,
    actor: Actor,
  ) {
    const key = `kido-issue-${idempotencyKey ?? randomUUID()}`;
    const requestHash = payloadHash(dto);
    const issueType = dto.issueType ?? 'ISSUE';
    const ref = await this.docNumbers.normalizeReference(dto.referenceType, dto.referenceNo);
    const note = dto.note?.trim() || describeIssue({ reasonCode: issueType, ...ref });
    const lines = mergeIssueLines(dto.items);
    const ctx = await this.lineContext(
      dto.warehouseId,
      lines.map((l) => l.variantId),
    );
    const replay = await this.replayIfExists(key, requestHash);
    if (replay)
      return this.dataSource
        .getRepository(InventoryIssue)
        .findOneBy({ issueId: Number(replay.localRef) });

    const opId = await this.inTx(key, requestHash, async (m) => {
      const issue = await m.save(
        m.create(InventoryIssue, {
          issueCode: await this.docNumbers.next('issue', m),
          warehouseId: dto.warehouseId,
          issueDate: new Date(),
          reasonCode: issueType,
          referenceType: ref.referenceType,
          referenceNo: ref.referenceNo,
          note,
        }),
      );
      for (const l of lines) {
        await m.save(
          m.create(InventoryIssueItem, {
            issueId: issue.issueId,
            variantId: l.variantId,
            quantity: l.quantity,
          }),
        );
      }
      const { op } = await this.ops.begin(m, {
        key,
        kind: 'issue',
        localRef: issue.issueId,
        method: 'POST',
        path: '/v1/stock/exports',
        payload: {
          type: issueType,
          warehouseId: ctx.platformWarehouseId,
          reasonCode: issueType,
          externalRef: { type: 'kido_issue', id: String(issue.issueId) },
          note: `${issue.issueCode} · ${note}`.slice(0, 2000),
          lines: lines.map((l) => ({
            externalProductId: variantExternalId(l.variantId),
            quantity: qty(l.quantity),
            ...(l.batchId ? { batchId: l.batchId } : {}),
          })),
        },
        context: {
          requestHash,
          actorId: actor.id ?? null,
          stockKeys: lines.map((l) => ({ variantId: l.variantId, warehouseId: dto.warehouseId })),
          ...ctx.lineCtx,
        },
      });
      return op.id;
    });
    if (opId) await this.dispatch(opId, ctx.lineCtx);
    const op = await this.ops.findByKey(key);
    return this.dataSource
      .getRepository(InventoryIssue)
      .findOneBy({ issueId: Number(op!.localRef) });
  }

  // ============================================================ transfers (A xuất, B nhập trong 1 chứng từ TRANSFER)
  async createTransfer(
    dto: {
      transferCode?: string;
      note?: string;
      referenceType?: string;
      referenceNo?: string;
      fromWarehouse: number;
      toWarehouse: number;
      items: { variantId: number; quantity: number }[];
    },
    idempotencyKey: string | undefined,
    actor: Actor,
  ) {
    if (dto.fromWarehouse === dto.toWarehouse)
      throw new BadRequestException('Kho chuyển và kho nhận không được giống nhau');
    const key = `kido-transfer-${idempotencyKey ?? dto.transferCode ?? randomUUID()}`;
    const requestHash = payloadHash(dto);
    const merged = new Map<number, number>();
    for (const it of dto.items)
      merged.set(it.variantId, (merged.get(it.variantId) ?? 0) + it.quantity);
    const lines = [...merged.entries()].sort(([a], [b]) => a - b);
    const from = await this.lineContext(
      dto.fromWarehouse,
      lines.map(([v]) => v),
    );
    const toPlatformId = await this.links.ensureWarehouse(dto.toWarehouse);
    const lineCtx: LineCtx = {
      items: from.lineCtx.items,
      warehouses: { ...from.lineCtx.warehouses, [toPlatformId]: dto.toWarehouse },
    };
    const replay = await this.replayIfExists(key, requestHash);
    if (replay) return this.loadTransfer(Number(replay.localRef));
    const ref = await this.docNumbers.normalizeReference(dto.referenceType, dto.referenceNo);
    const names = new Map<number, string>(
      (
        await this.dataSource.query(
          'SELECT warehouse_id, warehouse_name FROM warehouses WHERE warehouse_id = ANY($1)',
          [[dto.fromWarehouse, dto.toWarehouse]],
        )
      ).map((w: { warehouse_id: number; warehouse_name: string }) => [
        Number(w.warehouse_id),
        w.warehouse_name,
      ]),
    );
    const note =
      dto.note?.trim() ||
      describeTransfer({
        fromName: names.get(dto.fromWarehouse),
        toName: names.get(dto.toWarehouse),
        ...ref,
      });

    const opId = await this.inTx(key, requestHash, async (m) => {
      const transfer = await m.save(
        m.create(InventoryTransfer, {
          transferCode: await this.docNumbers.next('transfer', m),
          referenceType: ref.referenceType,
          referenceNo: ref.referenceNo,
          fromWarehouse: dto.fromWarehouse,
          toWarehouse: dto.toWarehouse,
          transferDate: new Date(),
          createdBy: (actor.id as number) ?? null,
          status: 'IN_TRANSIT',
          note,
        } as Partial<InventoryTransfer>),
      );
      for (const [variantId, quantity] of lines) {
        await m.save(
          m.create(InventoryTransferItem, {
            transferId: transfer.transferId,
            variantId,
            quantity,
          } as Partial<InventoryTransferItem>),
        );
      }
      const { op } = await this.ops.begin(m, {
        key,
        kind: 'transfer',
        localRef: transfer.transferId,
        method: 'POST',
        path: '/v1/stock/transfers',
        payload: {
          sourceWarehouseId: from.platformWarehouseId,
          targetWarehouseId: toPlatformId,
          externalRef: { type: 'kido_transfer', id: transfer.transferCode },
          note: `${transfer.transferCode} · ${note}`.slice(0, 2000),
          lines: lines.map(([variantId, quantity]) => ({
            externalProductId: variantExternalId(variantId),
            quantity: qty(quantity),
          })),
        },
        context: {
          requestHash,
          actorId: actor.id ?? null,
          stockKeys: lines.flatMap(([variantId]) => [
            { variantId, warehouseId: dto.fromWarehouse },
            { variantId, warehouseId: dto.toWarehouse },
          ]),
          ...lineCtx,
        },
      });
      return op.id;
    });
    if (opId) await this.dispatch(opId, lineCtx);
    return this.loadTransfer(Number((await this.ops.findByKey(key))!.localRef));
  }

  /** Platform transfers post both legs at once; "receive" only reports the result (or finishes a pending op). */
  async receiveTransfer(transferCode: string) {
    const transfer = await this.dataSource
      .getRepository(InventoryTransfer)
      .findOneBy({ transferCode });
    if (!transfer) throw new BadRequestException('Phiếu chuyển không tồn tại');
    if (transfer.status === 'RECEIVED') return this.loadTransfer(transfer.transferId);
    const [op] = await this.dataSource.query(
      `SELECT id, lease_until FROM inventory_platform_ops WHERE kind = 'transfer' AND local_ref = $1 AND status = 'PENDING'`,
      [String(transfer.transferId)],
    );
    if (!op)
      throw new ConflictException({
        statusCode: 409,
        code: 'TRANSFER_NOT_POSTED',
        message: 'Phiếu chuyển chưa được ghi sổ kho',
      });
    if (op.lease_until && new Date(op.lease_until).getTime() > Date.now()) throw inventoryPending();
    await this.dispatch(String(op.id));
    return this.loadTransfer(transfer.transferId);
  }

  private loadTransfer(transferId: number) {
    return this.dataSource
      .getRepository(InventoryTransfer)
      .findOne({ where: { transferId }, relations: { items: true } });
  }

  // ============================================================ orders
  /** Batches available for a variant, in the legacy GET /orders/batches/:variantId shape. batch_id is a local slot id. */
  async availableBatches(variantId: number) {
    const balances = await this.client.list<{
      warehouseId: string;
      batchId: string | null;
      batch?: { batchNumber?: string; expiresOn?: string | null } | null;
      available: string;
    }>('/v1/stock/balances', { externalProductId: variantExternalId(variantId) });
    const rows = balances.filter((b) => b.batchId && Number(b.available) > 0);
    const costs = await this.links.batchCosts(rows.map((r) => r.batchId!));
    const whNames = new Map<number, string>(
      (await this.dataSource.query('SELECT warehouse_id, warehouse_name FROM warehouses')).map(
        (w: any) => [Number(w.warehouse_id), w.warehouse_name],
      ),
    );
    const out: Record<string, unknown>[] = [];
    for (const r of rows) {
      const warehouseId = await this.links.warehouseLocalId(r.warehouseId);
      if (warehouseId == null) continue;
      out.push({
        batch_id: await this.links.slotId(r.batchId!, r.warehouseId),
        platform_batch_id: r.batchId,
        batch_number: r.batch?.batchNumber ?? null,
        expires_on: r.batch?.expiresOn ?? null,
        unit_cost: costs.get(r.batchId!) ?? null,
        remaining_quantity: Math.trunc(Number(r.available)),
        warehouse_id: warehouseId,
        warehouse_name: whNames.get(warehouseId) ?? null,
      });
    }
    return out;
  }

  /**
   * Admin confirmation (Pending -> Confirmed). Stores the chosen batch/warehouse per line; stock is NOT deducted
   * here (Q8: deducted when the order moves to Shipping).
   */
  async confirmOrder(
    orderId: number,
    items: { variantId: number; quantity: number; batchId?: number | null }[],
  ) {
    if (!Array.isArray(items) || items.length === 0)
      throw new BadRequestException('Chọn lô cho các sản phẩm trong đơn hàng.');
    const chosen: {
      variantId: number;
      quantity: number;
      warehouseId: number;
      platformBatchId: string;
      platformWarehouseId: string;
      unitCost: number | null;
    }[] = [];
    for (const it of items) {
      if (
        !it ||
        !Number.isInteger(it.variantId) ||
        !Number.isInteger(it.quantity) ||
        it.quantity < 1
      ) {
        throw new BadRequestException('Biến thể hoặc số lượng xác nhận không hợp lệ.');
      }
      const slotId = Number(it.batchId);
      if (!Number.isInteger(slotId) || slotId < 1)
        throw new BadRequestException('Hãy chọn lô cho từng sản phẩm.');
      const slot = await this.links.slot(slotId);
      if (!slot) throw new BadRequestException('Lô hàng đã chọn không hợp lệ.');
      const warehouseId = await this.links.warehouseLocalId(slot.warehouseId);
      if (warehouseId == null) throw new BadRequestException('Lô hàng thuộc kho chưa liên kết.');
      chosen.push({
        variantId: it.variantId,
        quantity: it.quantity,
        warehouseId,
        platformBatchId: slot.batchId,
        platformWarehouseId: slot.warehouseId,
        unitCost: null,
      });
    }
    if (new Set(chosen.map((c) => c.warehouseId)).size > 1)
      throw new BadRequestException('Hãy chọn các lô thuộc cùng một kho.');
    // Soft availability check (the hard check happens when the export is posted at Shipping).
    const short: InsufficientLine[] = [];
    const costs = await this.links.batchCosts(chosen.map((c) => c.platformBatchId));
    const need = new Map<string, number>();
    for (const c of chosen) {
      c.unitCost = costs.get(c.platformBatchId) ?? null;
      const k = `${c.variantId}|${c.platformBatchId}|${c.platformWarehouseId}`;
      need.set(k, (need.get(k) ?? 0) + c.quantity);
    }
    for (const [k, requested] of need) {
      const [variantId, batchId, warehouseId] = k.split('|');
      const bal = await this.client.get<{ totals?: { available?: string } }>('/v1/stock/balances', {
        warehouseId,
        batchId,
        externalProductId: variantExternalId(Number(variantId)),
        limit: 1,
      });
      const available = Math.trunc(Number(bal.totals?.available ?? 0));
      if (available < requested) {
        short.push({
          variantId: Number(variantId),
          warehouseId: chosen[0].warehouseId,
          requested,
          available,
        });
      }
    }
    if (short.length) throw insufficientStock(short, 'Lô đã chọn không đủ tồn');

    return this.dataSource.transaction(async (m) => {
      const [order] = await m.query(
        'SELECT order_id, status FROM orders WHERE order_id = $1 FOR UPDATE',
        [orderId],
      );
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.status !== 'Pending') throw new BadRequestException('Đơn đã xử lý');
      const lines: { variant_id: number; quantity: number }[] = await m.query(
        'SELECT product_detail_id AS variant_id, quantity FROM order_items WHERE order_id = $1',
        [orderId],
      );
      const required = new Map<number, number>();
      for (const l of lines) {
        if (!l.variant_id)
          throw new BadRequestException('Đơn hàng có sản phẩm chưa chọn biến thể.');
        required.set(l.variant_id, (required.get(l.variant_id) ?? 0) + l.quantity);
      }
      const requested = new Map<number, number>();
      for (const c of chosen)
        requested.set(c.variantId, (requested.get(c.variantId) ?? 0) + c.quantity);
      if (
        required.size !== requested.size ||
        [...required].some(([id, q]) => requested.get(id) !== q)
      ) {
        throw new BadRequestException('Sản phẩm và số lượng phải khớp với đơn hàng.');
      }
      await m.delete(InventoryPlatformOrderAllocation, { orderId });
      for (const c of chosen) {
        await m.save(
          m.create(InventoryPlatformOrderAllocation, {
            orderId,
            variantId: c.variantId,
            quantity: c.quantity,
            warehouseId: c.warehouseId,
            platformBatchId: c.platformBatchId,
            unitCost: c.unitCost == null ? null : String(c.unitCost),
            legacyDeducted: false,
          }),
        );
      }
      for (const [variantId] of requested) {
        const lineCosts = chosen.filter((c) => c.variantId === variantId && c.unitCost != null);
        if (lineCosts.length) {
          await m.query(
            'UPDATE order_items SET cost_price = $1 WHERE order_id = $2 AND product_detail_id = $3',
            [lineCosts[0].unitCost, orderId, variantId],
          );
        }
      }
      await m.query(`UPDATE orders SET status = 'Confirmed' WHERE order_id = $1`, [orderId]);
      await this.orderEvents.queueStatus(m, orderId);
      return {
        message: 'Xác nhận đơn hàng thành công (kho sẽ trừ khi chuyển sang Đang vận chuyển)',
        receiptId: null,
      };
    });
  }

  /**
   * Status change with stock effects (platform mode). Returns true when the change was fully handled here
   * (the caller then only writes the admin log); stock-free transitions are left to the caller (returns false).
   */
  async changeOrderStatus(
    orderId: number,
    prev: string,
    next: string,
    adminId: number | null,
  ): Promise<'handled' | 'plain'> {
    if (prev === 'Confirmed' && next === 'Shipping') {
      await this.shipOrder(orderId, adminId);
      return 'handled';
    }
    if (prev === 'Confirmed' && next === 'Cancelled') {
      const handled = await this.cancelConfirmedOrder(orderId, adminId);
      return handled ? 'handled' : 'plain';
    }
    return 'plain';
  }

  /** Drop the batch choice of an order (inside the caller's transaction, after the order row is locked). */
  async clearAllocations(m: EntityManager, orderId: number) {
    await m.delete(InventoryPlatformOrderAllocation, { orderId });
  }

  /** Throws 503/409 if a stock operation for the order is still in flight. */
  async assertNoPendingOrderOp(m: EntityManager, orderId: number) {
    if (
      (await this.ops.hasPending(m, 'order_ship', orderId)) ||
      (await this.ops.hasPending(m, 'order_return', orderId))
    ) {
      throw inventoryPending('Đơn đang được xử lý kho, vui lòng thử lại sau');
    }
  }

  private async shipOrder(orderId: number, adminId: number | null) {
    const key = `kido-order-${orderId}-ship`;
    const existing = await this.ops.findByKey(key);
    if (existing?.status === 'POSTED') return;

    const items: { variant_id: number; quantity: number }[] = await this.dataSource.query(
      'SELECT product_detail_id AS variant_id, quantity FROM order_items WHERE order_id = $1 ORDER BY order_item_id',
      [orderId],
    );
    if (!items.length || items.some((i) => !i.variant_id))
      throw new BadRequestException('Đơn hàng có sản phẩm chưa chọn biến thể.');
    const allocations = await this.dataSource
      .getRepository(InventoryPlatformOrderAllocation)
      .find({ where: { orderId }, order: { id: 'ASC' } });
    if (allocations.some((a) => a.legacyDeducted)) {
      // Confirmed before cutover: legacy already deducted stock at confirmation.
      return this.plainStatus(orderId, 'Confirmed', 'Shipping');
    }

    let warehouseId: number;
    let lines: {
      variantId: number;
      quantity: number;
      platformBatchId: string | null;
      unitCost: string | null;
    }[];
    if (allocations.length) {
      warehouseId = allocations[0].warehouseId;
      lines = allocations.map((a) => ({
        variantId: a.variantId,
        quantity: a.quantity,
        platformBatchId: a.platformBatchId,
        unitCost: a.unitCost,
      }));
    } else {
      const merged = new Map<number, number>();
      for (const i of items) merged.set(i.variant_id, (merged.get(i.variant_id) ?? 0) + i.quantity);
      warehouseId = await this.pickWarehouse(merged);
      lines = [...merged].map(([variantId, quantity]) => ({
        variantId,
        quantity,
        platformBatchId: null,
        unitCost: null,
      }));
    }
    const ctx = await this.lineContext(
      warehouseId,
      lines.map((l) => l.variantId),
    );
    const payload = {
      type: 'ISSUE',
      warehouseId: ctx.platformWarehouseId,
      externalRef: { type: 'order', id: String(orderId) },
      reasonCode: 'SALE',
      note: `Xuất kho từ đơn hàng ${orderCode(orderId)}`,
      lines: lines.map((l) => ({
        externalProductId: variantExternalId(l.variantId),
        quantity: qty(l.quantity),
        ...(l.platformBatchId ? { batchId: l.platformBatchId } : {}),
        ...(money(l.unitCost) !== undefined ? { unitCost: money(l.unitCost) } : {}),
      })),
    };
    const opId = await this.dataSource.transaction(async (m) => {
      const [order] = await m.query('SELECT status FROM orders WHERE order_id = $1 FOR UPDATE', [
        orderId,
      ]);
      if (!order) throw new NotFoundException('Order not found');
      if (order.status !== 'Confirmed')
        throw new BadRequestException(`Không thể chuyển đơn từ ${order.status} sang Shipping`);
      // Số phiếu XK chỉ cấp khi chưa có op (gửi lại không làm nhảy số).
      const documentCode = existing ? undefined : await this.docNumbers.next('issue', m);
      const { state, op } = await this.ops.begin(m, {
        key,
        kind: 'order_ship',
        localRef: orderId,
        method: 'POST',
        path: '/v1/stock/exports',
        payload,
        context: {
          actorId: adminId,
          ...(documentCode ? { documentCode } : {}),
          lineVariants: lines.map((l) => l.variantId),
          stockKeys: lines.map((l) => ({ variantId: l.variantId, warehouseId })),
          ...ctx.lineCtx,
        },
      });
      return state === 'posted' ? null : op.id;
    });
    if (opId) await this.dispatch(opId, ctx.lineCtx);
  }

  private async cancelConfirmedOrder(orderId: number, adminId: number | null): Promise<boolean> {
    const allocations = await this.dataSource
      .getRepository(InventoryPlatformOrderAllocation)
      .find({ where: { orderId }, order: { id: 'ASC' } });
    const legacy = allocations.filter((a) => a.legacyDeducted);
    if (!legacy.length) {
      // Nothing was deducted yet (platform deducts at Shipping): plain status change; the caller clears allocations.
      return false;
    }
    // Confirmed before cutover: give the stock back (CUSTOMER_RETURN) into the warehouse/batch it came from.
    const warehouseId = legacy[0].warehouseId;
    const ctx = await this.lineContext(
      warehouseId,
      legacy.map((a) => a.variantId),
    );
    const payload = {
      type: 'CUSTOMER_RETURN',
      warehouseId: ctx.platformWarehouseId,
      externalRef: { type: 'order', id: String(orderId) },
      reasonCode: 'ORDER_CANCELLED',
      note: 'Hoàn tồn do huỷ đơn (đơn xác nhận trước khi chuyển kho sang platform)',
      lines: legacy.map((a) => ({
        externalProductId: variantExternalId(a.variantId),
        quantity: qty(a.quantity),
        ...(a.platformBatchId
          ? { batchId: a.platformBatchId }
          : { batch: { batchNumber: `OPENING-W${a.warehouseId}` } }),
        ...(money(a.unitCost) !== undefined ? { unitCost: money(a.unitCost) } : {}),
      })),
    };
    const opId = await this.dataSource.transaction(async (m) => {
      const [order] = await m.query('SELECT status FROM orders WHERE order_id = $1 FOR UPDATE', [
        orderId,
      ]);
      if (!order || order.status !== 'Confirmed')
        throw new BadRequestException('Đơn không còn ở trạng thái Confirmed');
      const { state, op } = await this.ops.begin(m, {
        key: `kido-order-${orderId}-cancel-return`,
        kind: 'order_return',
        localRef: orderId,
        method: 'POST',
        path: '/v1/stock/imports',
        payload,
        context: {
          actorId: adminId,
          stockKeys: legacy.map((a) => ({ variantId: a.variantId, warehouseId: a.warehouseId })),
          ...ctx.lineCtx,
        },
      });
      return state === 'posted' ? null : op.id;
    });
    if (opId) await this.dispatch(opId, ctx.lineCtx);
    return true;
  }

  private async plainStatus(orderId: number, from: string, to: string) {
    await this.dataSource.transaction(async (m) => {
      const [order] = await m.query('SELECT status FROM orders WHERE order_id = $1 FOR UPDATE', [
        orderId,
      ]);
      if (!order || order.status !== from)
        throw new BadRequestException(`Không thể chuyển đơn từ ${order?.status} sang ${to}`);
      await m.query('UPDATE orders SET status = $1 WHERE order_id = $2', [to, orderId]);
      await this.orderEvents.queueStatus(m, orderId);
    });
  }

  /** No batch chosen at confirmation: default warehouse, else the single linked warehouse that can serve every line. */
  private async pickWarehouse(needed: Map<number, number>): Promise<number> {
    if (this.cfg.defaultWarehouseId) return this.cfg.defaultWarehouseId;
    const candidates: { local_id: string; platform_id: string }[] = await this.dataSource.query(
      `SELECT local_id, platform_id FROM inventory_platform_links WHERE kind = 'warehouse' ORDER BY local_id`,
    );
    for (const c of candidates) {
      const res = await this.client.post<{
        data: { externalProductId?: string; available: string }[];
      }>('/v1/stock/availability', {
        warehouseId: c.platform_id,
        items: [...needed.keys()].map((v) => ({ externalProductId: variantExternalId(v) })),
      });
      const avail = new Map(res.data.map((d) => [d.externalProductId, Number(d.available)]));
      if ([...needed].every(([v, q]) => (avail.get(variantExternalId(v)) ?? 0) >= q))
        return Number(c.local_id);
    }
    throw insufficientStock(
      [...needed].map(([variantId, requested]) => ({
        variantId,
        warehouseId: null,
        requested,
        available: 0,
      })),
      'Không có kho nào đủ hàng cho đơn này — hãy xác nhận đơn và chọn lô',
    );
  }

  // ============================================================ history
  async history(variantId: number, warehouseId?: number) {
    const platformWarehouseId = warehouseId
      ? await this.links.ensureWarehouse(warehouseId)
      : undefined;
    const movements = await this.client.list<PlatformMovement>(
      '/v1/ledger',
      {
        externalProductId: variantExternalId(variantId),
        ...(platformWarehouseId ? { warehouseId: platformWarehouseId } : {}),
      },
      20_000,
    );
    const whIds = [...new Set(movements.map((m) => m.warehouseId))];
    const map = new Map<string, number | null>();
    for (const id of whIds) map.set(id, await this.links.warehouseLocalId(id));
    return buildHistory(variantId, movements, (id) => map.get(id) ?? null);
  }

  // ============================================================ helpers
  private async lineContext(warehouseId: number, variantIds: number[]) {
    const platformWarehouseId = await this.links.ensureWarehouse(warehouseId);
    const items: Record<string, number> = {};
    for (const v of [...new Set(variantIds)]) items[await this.links.ensureVariant(v)] = v;
    return {
      platformWarehouseId,
      lineCtx: { items, warehouses: { [platformWarehouseId]: warehouseId } } as LineCtx,
    };
  }

  /** Ingress idempotency: same key + same request -> return the stored result; same key + other request -> 409. */
  private async replayIfExists(
    key: string,
    requestHash: string,
  ): Promise<InventoryPlatformOp | null> {
    const op = await this.ops.findByKey(key);
    if (!op || op.status === 'REJECTED') return null;
    if (op.context?.requestHash !== requestHash) {
      throw new ConflictException({
        statusCode: 409,
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'Idempotency-Key đã dùng cho một yêu cầu khác',
      });
    }
    if (op.status === 'POSTED') return op;
    if (op.status === 'NEEDS_ATTENTION') {
      throw new ConflictException({
        statusCode: 409,
        code: 'INVENTORY_NEEDS_ATTENTION',
        message: 'Thao tác kho cần kiểm tra thủ công',
      });
    }
    if (op.leaseUntil && op.leaseUntil.getTime() > Date.now()) throw inventoryPending();
    await this.dispatch(op.id);
    return (await this.ops.findByKey(key))!;
  }

  /**
   * TX1 of an ingress-idempotent write. A concurrent request with the same key loses the insert race and
   * gets IDEMPOTENCY_KEY_REUSED from begin(); in that case wait for the winner and replay its result.
   * Returns null when the op was already finished by the winner.
   */
  private async inTx(
    key: string,
    requestHash: string,
    work: (m: EntityManager) => Promise<string>,
  ): Promise<string | null> {
    try {
      return await this.dataSource.transaction(work);
    } catch (e: any) {
      if (e?.response?.code !== 'IDEMPOTENCY_KEY_REUSED') throw e;
      const op = await this.replayIfExists(key, requestHash);
      if (!op) throw e;
      return null;
    }
  }

  private async dispatch(opId: string, lineCtx?: LineCtx) {
    try {
      return await this.ops.dispatch(opId);
    } catch (e: any) {
      // Re-map INSUFFICIENT_STOCK lines with local ids.
      if (
        lineCtx &&
        e?.response?.code === 'INSUFFICIENT_STOCK' &&
        Array.isArray(e.response.lines)
      ) {
        const op = await this.dataSource.getRepository(InventoryPlatformOp).findOneBy({ id: opId });
        const raw = ((op?.result as any)?.error?.details?.lines ?? []) as Record<string, unknown>[];
        if (raw.length)
          throw insufficientStock(raw.map(this.resolveLineFactory(lineCtx)), e.response.message);
      }
      throw e;
    }
  }

  /** Expose for the reconciliation loop / CLI. */
  get opsService() {
    return this.ops;
  }

  get readModelService() {
    return this.readModel;
  }
}

/** Gộp dòng xuất trùng (cùng biến thể + cùng lô), sắp theo biến thể để request hash ổn định. */
export function mergeIssueLines(
  items: { variantId: number; quantity: number; batchId?: string | null }[],
): { variantId: number; quantity: number; batchId: string | null }[] {
  const merged = new Map<string, { variantId: number; quantity: number; batchId: string | null }>();
  for (const it of items) {
    const batchId = it.batchId ? String(it.batchId).toLowerCase() : null;
    const k = `${it.variantId}|${batchId ?? ''}`;
    const row = merged.get(k) ?? { variantId: it.variantId, quantity: 0, batchId };
    row.quantity += it.quantity;
    merged.set(k, row);
  }
  return [...merged.values()].sort(
    (a, b) =>
      a.variantId - b.variantId || String(a.batchId ?? '').localeCompare(String(b.batchId ?? '')),
  );
}

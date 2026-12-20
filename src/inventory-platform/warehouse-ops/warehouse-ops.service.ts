import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { InventoryPlatformClient } from '../platform-client';
import {
  InventoryPlatformLinksService,
  variantExternalId,
} from '../inventory-platform-links.service';
import {
  InventoryPlatformReadModelService,
  StockKey,
} from '../inventory-platform-read-model.service';
import { InventoryPlatformConfig } from '../inventory-platform.config';
import { DocumentNumberService } from '../../common/document-number/document-number.service';
import { DocumentKind } from '../../common/document-number/document-rules';
import { PlatformError, toHttpException } from '../platform-errors';
import {
  ADJUSTMENT_REASONS,
  BATCH_STATUS_LABELS,
  SETTABLE_BATCH_STATUSES,
  STOCKTAKE_STATUS_LABELS,
  dayBoundary,
  decimal,
  maskStocktakeLine,
  productDetailIdOf,
  receiptItemIdOfBatch,
  signedQuantity,
  toNum,
  typeLabel,
} from './warehouse-ops.labels';

interface Doc {
  id: string;
  documentNo: string;
  type: string;
  status: string;
  sourceWarehouseId: string | null;
  targetWarehouseId: string | null;
  reasonCode: string | null;
  externalRef: { type: string; id: string } | null;
  reversalOfDocumentId: string | null;
  occurredAt: string;
  note: string | null;
  reversedBy?: { id: string; documentNo: string } | null;
  lines?: DocLine[];
  movements?: Movement[];
}
interface DocLine {
  lineNo?: number;
  sku?: string | null;
  externalProductId?: string | null;
  quantity: string;
  unitCost?: string | null;
  direction?: string | null;
  batchId?: string | null;
}
interface StocktakeLine {
  id: string;
  lineNo: number;
  sku: string;
  batchId?: string | null;
  fromSnapshot?: boolean;
  systemQuantity?: string | null;
  countedQuantity?: string | null;
  difference?: string | null;
}
interface Stocktake {
  id: string;
  stocktakeNo: string;
  status: string;
  warehouseId: string;
  freezeMode: string;
  scopeType: string;
  note?: string | null;
  createdAt: string;
  snapshotAt?: string | null;
  submittedAt?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  adjustmentDocumentId?: string | null;
  summary?: Record<string, unknown> | null;
  lines?: StocktakeLine[];
}
interface OrderRow {
  order_id: number | string;
  status: string;
  created_at: Date | string;
  updated_at: Date | string;
  full_name: string | null;
  phone_number: string | null;
  email: string | null;
}
interface Movement {
  documentId: string;
  documentNo: string;
  documentType: string;
  movementType: string;
  warehouseId: string;
  itemId: string;
  sku: string;
  batchId: string | null;
  quantity: string;
  onHandBefore: string;
  onHandAfter: string;
  occurredAt: string;
}
interface Batch {
  id: string;
  itemId: string;
  sku: string;
  batchNumber: string;
  manufacturedOn: string | null;
  expiresOn: string | null;
  expired: boolean;
  status: string;
  firstReceivedAt: string | null;
  onHand?: string;
  version: number;
  balances?: { warehouseId: string; onHand: string }[];
}
export interface OpActor {
  id: number | null;
  permissions: string[];
}
export interface StocktakeCountInput {
  lineId?: string;
  productDetailId?: number;
  batchId?: string;
  countedQuantity: number;
}
/** Thân request cho stocktakeAction (counts | complete: note | cancel: reason). */
export interface StocktakeActionBody {
  counts?: StocktakeCountInput[];
  note?: string;
  reason?: string;
}
type BatchSource = Awaited<ReturnType<WarehouseOpsService['batchSource']>>;
type Page<T> = { data: T[]; page?: { nextCursor?: string | null; hasMore?: boolean } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const assertUuid = (id: string, what: string) => {
  if (!UUID.test(String(id ?? ''))) throw new BadRequestException(`${what} không hợp lệ`);
};

/**
 * Nghiệp vụ kho trên Inventory Platform (DESIGN warehouse-operations): chứng từ, điều chỉnh, kiểm kê,
 * truy xuất lô, thu hồi. Dữ liệu nằm ở platform; BE chỉ phân quyền, ánh xạ id/ tên và làm mới read model.
 */
@Injectable()
export class WarehouseOpsService {
  constructor(
    private readonly cfg: InventoryPlatformConfig,
    private readonly client: InventoryPlatformClient,
    private readonly links: InventoryPlatformLinksService,
    private readonly readModel: InventoryPlatformReadModelService,
    private readonly dataSource: DataSource,
    private readonly docNumbers: DocumentNumberService,
  ) {}

  // ================================================================ chứng từ
  async listDocuments(q: {
    type?: string;
    warehouseId?: number;
    from?: string;
    to?: string;
    cursor?: string;
    limit?: number;
  }) {
    this.assertEnabled();
    const whPlatform = q.warehouseId
      ? await this.links.ensureWarehouse(Number(q.warehouseId))
      : null;
    const res = await this.call(() =>
      this.client.get<Page<Doc>>('/v1/documents', {
        type: q.type || undefined,
        from: dayBoundary(q.from, 'start'),
        to: dayBoundary(q.to, 'end'),
        cursor: q.cursor || undefined,
        limit: Math.min(Math.max(Number(q.limit) || 50, 1), 200),
      }),
    );
    const rows = whPlatform
      ? res.data.filter(
          (d) => d.sourceWarehouseId === whPlatform || d.targetWarehouseId === whPlatform,
        )
      : res.data;
    const ctx = await this.context();
    const codes = await this.localCodes(rows);
    return {
      data: rows.map((d) => this.summary(d, ctx, codes.get(d.id))),
      nextCursor: res.page?.hasMore ? (res.page.nextCursor ?? null) : null,
    };
  }

  async getDocument(id: string) {
    this.assertEnabled();
    assertUuid(id, 'Mã chứng từ');
    const d = await this.call(() => this.client.get<Doc>(`/v1/documents/${id}`));
    const ctx = await this.context();
    const batchNos = await this.batchNumbers([
      ...(d.lines ?? []).map((l) => l.batchId),
      ...(d.movements ?? []).map((m) => m.batchId),
    ]);
    const ids = [
      ...(d.lines ?? []).map((l) => productDetailIdOf(l.sku ?? l.externalProductId)),
      ...(d.movements ?? []).map((m) => productDetailIdOf(m.sku)),
    ];
    const names = await this.productNames(ids);
    const codes = await this.localCodes([d]);
    return {
      ...this.summary(d, ctx, codes.get(d.id)),
      reversedBy: d.reversedBy ?? null,
      lines: (d.lines ?? []).map((l) => {
        const pid = productDetailIdOf(l.sku ?? l.externalProductId);
        return {
          lineNo: l.lineNo,
          productDetailId: pid,
          ...this.nameOf(names, pid),
          quantity: toNum(l.quantity),
          unitCost: toNum(l.unitCost),
          direction: l.direction ?? null,
          batchId: l.batchId ?? null,
          batchNumber: (l.batchId && batchNos.get(l.batchId)) || null,
        };
      }),
      movements: (d.movements ?? []).map((m) => {
        const pid = productDetailIdOf(m.sku);
        return {
          warehouseId: ctx.whLocal.get(m.warehouseId) ?? null,
          warehouseName: ctx.whName.get(m.warehouseId) ?? null,
          movementType: m.movementType,
          productDetailId: pid,
          ...this.nameOf(names, pid),
          batchId: m.batchId,
          batchNumber: (m.batchId && batchNos.get(m.batchId)) || null,
          quantity: signedQuantity(m.movementType, m.quantity),
          onHandBefore: toNum(m.onHandBefore),
          onHandAfter: toNum(m.onHandAfter),
        };
      }),
    };
  }

  async reverseDocument(
    id: string,
    body: { reasonCode?: string; note?: string },
    actor: OpActor,
    idempotencyKey?: string,
  ) {
    this.assertEnabled();
    assertUuid(id, 'Mã chứng từ');
    const reasonCode = String(body?.reasonCode ?? '').trim();
    if (!reasonCode) throw new BadRequestException('Nhập lý do đảo chứng từ');
    const res = await this.call(() =>
      this.client.post<{ document: Doc; movements: Movement[] }>(
        `/v1/documents/${id}/reverse`,
        {
          reasonCode: reasonCode.slice(0, 64),
          ...(body.note ? { note: String(body.note).slice(0, 2000) } : {}),
        },
        { idempotencyKey: this.key('reverse', idempotencyKey), actorId: actor.id ?? undefined },
      ),
    );
    await this.refreshFromMovements(res.movements);
    return this.summary(res.document, await this.context());
  }

  // ================================================================ điều chỉnh
  async createAdjustment(
    dto: {
      warehouseId: number;
      reasonCode: string;
      note?: string;
      items: {
        variantId: number;
        direction: 'IN' | 'OUT';
        quantity: number;
        batchId?: string;
        unitCost?: number;
      }[];
    },
    actor: OpActor,
    idempotencyKey?: string,
  ) {
    this.assertEnabled();
    if (!(ADJUSTMENT_REASONS as readonly string[]).includes(dto.reasonCode))
      throw new BadRequestException(`Lý do phải là ${ADJUSTMENT_REASONS.join(', ')}`);
    if (!Array.isArray(dto.items) || !dto.items.length)
      throw new BadRequestException('Thêm ít nhất một dòng');
    const warehouseId = await this.links.ensureWarehouse(Number(dto.warehouseId));
    const items: Record<string, number> = {};
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const lines: Record<string, unknown>[] = [];
    for (const it of dto.items) {
      if (
        !Number.isInteger(it.variantId) ||
        !(it.quantity > 0) ||
        !['IN', 'OUT'].includes(it.direction)
      )
        throw new BadRequestException('Dòng điều chỉnh không hợp lệ');
      if (it.batchId) assertUuid(it.batchId, 'Lô');
      items[await this.links.ensureVariant(it.variantId)] = it.variantId;
      lines.push({
        externalProductId: variantExternalId(it.variantId),
        quantity: decimal(it.quantity),
        direction: it.direction,
        ...(it.unitCost != null && it.unitCost >= 0 ? { unitCost: decimal(it.unitCost) } : {}),
        ...(it.batchId
          ? { batchId: it.batchId }
          : it.direction === 'IN'
            ? { batch: { batchNumber: `ADJ-${day}` } }
            : {}),
      });
    }
    const res = await this.call(
      () =>
        this.client.post<{ document: Doc; movements: Movement[] }>(
          '/v1/stock/adjustments',
          {
            warehouseId,
            reasonCode: dto.reasonCode,
            externalRef: { type: 'kido_adjustment', id: randomUUID() },
            ...(dto.note ? { note: String(dto.note).slice(0, 2000) } : {}),
            lines,
          },
          {
            idempotencyKey: this.key('adjustment', idempotencyKey),
            actorId: actor.id ?? undefined,
          },
        ),
      { items, warehouses: { [warehouseId]: Number(dto.warehouseId) } },
    );
    await this.refreshFromMovements(res.movements);
    return this.summary(res.document, await this.context());
  }

  // ================================================================ kiểm kê
  async createStocktake(
    dto: { warehouseId: number; productDetailIds?: number[]; freeze?: boolean; note?: string },
    actor: OpActor,
    idempotencyKey?: string,
  ) {
    this.assertEnabled();
    const warehouseId = await this.links.ensureWarehouse(Number(dto.warehouseId));
    const ids = [...new Set((dto.productDetailIds ?? []).map(Number).filter(Number.isInteger))];
    const itemIds: string[] = [];
    for (const id of ids) itemIds.push(await this.links.ensureVariant(id));
    const st = await this.call(() =>
      this.client.post<{ id: string }>(
        '/v1/stocktakes',
        {
          warehouseId,
          scopeType: itemIds.length ? 'ITEM' : 'WAREHOUSE',
          scope: itemIds.length ? { itemIds } : {},
          freezeMode: dto.freeze === false ? 'NONE' : 'BLOCK_MOVEMENTS',
          ...(dto.note ? { note: String(dto.note).slice(0, 2000) } : {}),
        },
        { idempotencyKey: this.key('stocktake', idempotencyKey), actorId: actor.id ?? undefined },
      ),
    );
    return this.getStocktake(st.id, actor);
  }

  async listStocktakes(q: { warehouseId?: number; status?: string; cursor?: string }) {
    this.assertEnabled();
    const whPlatform = q.warehouseId
      ? await this.links.ensureWarehouse(Number(q.warehouseId))
      : null;
    const res = await this.call(() =>
      this.client.get<Page<Stocktake>>('/v1/stocktakes', {
        warehouseId: whPlatform ?? undefined,
        status: q.status || undefined,
        cursor: q.cursor || undefined,
        limit: 50,
      }),
    );
    const ctx = await this.context();
    return {
      data: res.data.map((s) => this.stocktakeHeader(s, ctx)),
      nextCursor: res.page?.hasMore ? (res.page.nextCursor ?? null) : null,
    };
  }

  async getStocktake(id: string, actor: OpActor) {
    this.assertEnabled();
    assertUuid(id, 'Mã phiếu kiểm kê');
    const st = await this.call(() => this.client.get<Stocktake>(`/v1/stocktakes/${id}`));
    return this.stocktakeView(st, actor);
  }

  async stocktakeAction(
    id: string,
    action: 'start' | 'counts' | 'submit' | 'complete' | 'cancel',
    body: StocktakeActionBody,
    actor: OpActor,
    idempotencyKey?: string,
  ) {
    this.assertEnabled();
    assertUuid(id, 'Mã phiếu kiểm kê');
    let payload: unknown = {};
    if (action === 'counts') {
      const counts = Array.isArray(body?.counts) ? body.counts : [];
      if (!counts.length) throw new BadRequestException('Chưa có số đếm');
      const mapped: Record<string, unknown>[] = [];
      for (const c of counts) {
        const counted = Number(c?.countedQuantity);
        if (!Number.isFinite(counted) || counted < 0)
          throw new BadRequestException('Số đếm không hợp lệ');
        if (c.lineId) {
          assertUuid(c.lineId, 'Dòng kiểm kê');
          mapped.push({ lineId: c.lineId, countedQuantity: decimal(counted) });
        } else {
          const pid = Number(c.productDetailId);
          if (!Number.isInteger(pid)) throw new BadRequestException('Thiếu sản phẩm cho số đếm');
          if (c.batchId) assertUuid(c.batchId, 'Lô');
          await this.links.ensureVariant(pid);
          mapped.push({
            externalProductId: variantExternalId(pid),
            ...(c.batchId ? { batchId: c.batchId } : {}),
            countedQuantity: decimal(counted),
          });
        }
      }
      payload = { counts: mapped };
    } else if (action === 'complete') {
      payload = body?.note ? { note: String(body.note).slice(0, 2000) } : {};
    } else if (action === 'cancel') {
      payload = body?.reason ? { reason: String(body.reason).slice(0, 64) } : {};
    }
    const res = await this.call(() =>
      this.client.post<{ movements?: Movement[] }>(`/v1/stocktakes/${id}/${action}`, payload, {
        idempotencyKey: this.key(`stocktake-${action}`, idempotencyKey),
        actorId: actor.id ?? undefined,
      }),
    );
    if (action === 'complete') await this.refreshFromMovements(res?.movements ?? []);
    return this.getStocktake(id, actor);
  }

  // ================================================================ lô / truy xuất
  async searchBatches(q: string) {
    this.assertEnabled();
    const term = String(q ?? '').trim();
    if (!term) return [];
    const found = new Map<string, Batch>();
    const byNumber = await this.call(() =>
      this.client.get<Page<Batch>>('/v1/batches', { batchNumber: term, limit: 50 }),
    );
    byNumber.data.forEach((b) => found.set(b.id, b));
    const products: { product_detail_id: number }[] = await this.dataSource.query(
      `SELECT d.product_detail_id FROM product_details d JOIN products p ON p.product_id = d.product_id
        WHERE d.deleted_at IS NULL AND (p.product_name ILIKE $1 OR d.name ILIKE $1 OR d.product_detail_id::text = $2)
        ORDER BY d.product_detail_id LIMIT 10`,
      [`%${term.replace(/[%_]/g, '\\$&')}%`, term],
    );
    for (const p of products) {
      if (!(await this.links.hasVariantLink(Number(p.product_detail_id)))) continue;
      const page = await this.call(() =>
        this.client.get<Page<Batch>>('/v1/batches', {
          externalProductId: variantExternalId(Number(p.product_detail_id)),
          limit: 50,
        }),
      );
      page.data.forEach((b) => found.set(b.id, b));
    }
    const list = [...found.values()];
    const names = await this.productNames(list.map((b) => productDetailIdOf(b.sku)));
    return list.map((b) => {
      const pid = productDetailIdOf(b.sku);
      return {
        id: b.id,
        batchNumber: b.batchNumber,
        productDetailId: pid,
        ...this.nameOf(names, pid),
        status: b.status,
        statusLabel: BATCH_STATUS_LABELS[b.status] ?? b.status,
        expiresOn: b.expiresOn,
        onHand: toNum(b.onHand ?? null),
      };
    });
  }

  async traceBatch(id: string) {
    this.assertEnabled();
    assertUuid(id, 'Mã lô');
    const batch = await this.call(() => this.client.get<Batch>(`/v1/batches/${id}`));
    const history = await this.call(() =>
      this.client.list<Movement>(`/v1/batches/${id}/history`, {}, 5000),
    );
    const ctx = await this.context();
    const pid = productDetailIdOf(batch.sku);
    const names = await this.productNames([pid]);

    // chứng từ liên quan → biết chứng từ nào thuộc đơn hàng (externalRef order)
    const docIds = [...new Set(history.map((m) => m.documentId))].slice(0, 200);
    const docs = new Map<string, Doc>();
    for (const did of docIds) {
      try {
        docs.set(did, await this.client.get<Doc>(`/v1/documents/${did}`));
      } catch {
        /* chứng từ không đọc được: bỏ qua trên dòng thời gian */
      }
    }
    const orderQty = new Map<number, number>();
    for (const m of history) {
      const ref = docs.get(m.documentId)?.externalRef;
      if (ref?.type !== 'order') continue;
      const oid = Number(ref.id);
      if (!Number.isInteger(oid)) continue;
      orderQty.set(oid, (orderQty.get(oid) ?? 0) - signedQuantity(m.movementType, m.quantity));
    }
    const orders = await this.orderRows([...orderQty.keys()]);

    return {
      batch: {
        id: batch.id,
        batchNumber: batch.batchNumber,
        status: batch.status,
        statusLabel: BATCH_STATUS_LABELS[batch.status] ?? batch.status,
        version: batch.version,
        manufacturedOn: batch.manufacturedOn,
        expiresOn: batch.expiresOn,
        expired: Boolean(batch.expired),
        firstReceivedAt: batch.firstReceivedAt,
        productDetailId: pid,
        ...this.nameOf(names, pid),
      },
      source: await this.batchSource(batch),
      balances: (batch.balances ?? [])
        .filter((b) => Number(b.onHand) !== 0)
        .map((b) => ({
          warehouseId: ctx.whLocal.get(b.warehouseId) ?? null,
          warehouseName: ctx.whName.get(b.warehouseId) ?? null,
          onHand: toNum(b.onHand),
        })),
      timeline: [...history]
        .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
        .map((m) => ({
          occurredAt: m.occurredAt,
          documentId: m.documentId,
          documentNo: m.documentNo,
          documentType: m.documentType,
          typeLabel: typeLabel(m.documentType),
          orderId:
            docs.get(m.documentId)?.externalRef?.type === 'order'
              ? Number(docs.get(m.documentId)!.externalRef!.id)
              : null,
          warehouseName: ctx.whName.get(m.warehouseId) ?? null,
          quantity: signedQuantity(m.movementType, m.quantity),
          onHandAfter: toNum(m.onHandAfter),
        })),
      orders: orders
        .map((o) => ({ ...o, quantity: orderQty.get(o.orderId) ?? 0 }))
        .filter((o) => o.quantity !== 0),
    };
  }

  async setBatchStatus(
    id: string,
    body: { status?: string; version?: number; reason?: string },
    actor: OpActor,
    idempotencyKey?: string,
  ) {
    this.assertEnabled();
    assertUuid(id, 'Mã lô');
    const status = String(body?.status ?? '');
    if (!(SETTABLE_BATCH_STATUSES as readonly string[]).includes(status))
      throw new BadRequestException(`Trạng thái lô phải là ${SETTABLE_BATCH_STATUSES.join(', ')}`);
    const version = Number(body?.version);
    if (!Number.isInteger(version) || version < 1)
      throw new BadRequestException('Thiếu version của lô');
    const reason = String(body?.reason ?? '').trim();
    await this.call(() =>
      this.client.patch(
        `/v1/batches/${id}`,
        {
          version,
          status,
          ...(reason ? { reasonCode: reason.slice(0, 64), note: reason.slice(0, 2000) } : {}),
        },
        {
          idempotencyKey: this.key('batch-status', idempotencyKey),
          actorId: actor.id ?? undefined,
        },
      ),
    );
    return this.traceBatch(id);
  }

  async traceOrder(orderId: number) {
    this.assertEnabled();
    const [order] = await this.orderRows([orderId]);
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
    const docs = await this.call(() =>
      this.client.list<Doc>(
        '/v1/documents',
        { externalRefType: 'order', externalRefId: String(orderId) },
        200,
      ),
    );
    const ctx = await this.context();
    const perKey = new Map<
      string,
      { pid: number | null; batchId: string | null; warehouseId: string; qty: number }
    >();
    for (const d of docs) {
      const full = await this.call(() => this.client.get<Doc>(`/v1/documents/${d.id}`));
      for (const m of full.movements ?? []) {
        const k = `${m.sku}|${m.batchId}|${m.warehouseId}`;
        const row = perKey.get(k) ?? {
          pid: productDetailIdOf(m.sku),
          batchId: m.batchId,
          warehouseId: m.warehouseId,
          qty: 0,
        };
        row.qty -= signedQuantity(m.movementType, m.quantity);
        perKey.set(k, row);
      }
    }
    const rows = [...perKey.values()].filter((r) => r.qty !== 0);
    const batches = new Map<string, Batch>();
    for (const r of rows)
      if (r.batchId && !batches.has(r.batchId))
        batches.set(
          r.batchId,
          await this.call(() => this.client.get<Batch>(`/v1/batches/${r.batchId}`)),
        );
    const sources = new Map<string, BatchSource>();
    for (const [bid, b] of batches) sources.set(bid, await this.batchSource(b));

    const items: { product_detail_id: number; quantity: number }[] = await this.dataSource.query(
      'SELECT product_detail_id, quantity FROM order_items WHERE order_id = $1 ORDER BY id',
      [orderId],
    );
    const names = await this.productNames([
      ...items.map((i) => i.product_detail_id),
      ...rows.map((r) => r.pid),
    ]);
    return {
      order,
      items: items.map((it) => {
        const pid = Number(it.product_detail_id);
        return {
          productDetailId: pid,
          ...this.nameOf(names, pid),
          quantity: Number(it.quantity),
          batches: rows
            .filter((r) => r.pid === pid)
            .map((r) => {
              const b = r.batchId ? batches.get(r.batchId) : undefined;
              const s = r.batchId ? sources.get(r.batchId) : null;
              return {
                batchId: r.batchId,
                batchNumber: b?.batchNumber ?? null,
                warehouseName: ctx.whName.get(r.warehouseId) ?? null,
                quantity: r.qty,
                receiptCode: s?.receiptCode ?? null,
                supplierName: s?.supplierName ?? null,
                receivedAt: s?.receivedAt ?? b?.firstReceivedAt ?? null,
              };
            }),
        };
      }),
    };
  }

  // ================================================================ helpers
  private assertEnabled() {
    if (!this.cfg.enabled)
      throw new ConflictException({
        statusCode: 409,
        code: 'INVENTORY_PLATFORM_DISABLED',
        message: 'Nghiệp vụ kho nâng cao chỉ dùng được khi hệ thống kho (platform) đang bật',
      });
  }

  private key(kind: string, idempotencyKey?: string) {
    return `kido-${kind}-${idempotencyKey || randomUUID()}`;
  }

  /** Gọi platform; đổi PlatformError thành lỗi HTTP có mã (INSUFFICIENT_STOCK kèm id local). */
  private async call<T>(
    fn: () => Promise<T>,
    lineCtx?: { items: Record<string, number>; warehouses: Record<string, number> },
  ): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof PlatformError)
        throw toHttpException(e, (l) => ({
          variantId: lineCtx?.items[String(l.itemId)] ?? null,
          warehouseId: lineCtx?.warehouses[String(l.warehouseId)] ?? null,
          requested: Number(l.requested),
          available: Number(l.available),
        }));
      throw e;
    }
  }

  private async context() {
    const rows: { local_id: string; platform_id: string; warehouse_name: string | null }[] =
      await this.dataSource.query(
        `SELECT l.local_id, l.platform_id, w.warehouse_name FROM inventory_platform_links l
           LEFT JOIN warehouses w ON w.warehouse_id = l.local_id WHERE l.kind = 'warehouse'`,
      );
    return {
      whLocal: new Map(rows.map((r) => [r.platform_id, Number(r.local_id)])),
      whName: new Map(rows.map((r) => [r.platform_id, r.warehouse_name ?? `Kho #${r.local_id}`])),
    };
  }

  /** Số phiếu nội bộ (NK/XK/CK…) theo externalRef của chứng từ platform. */
  private async localCodes(docs: Doc[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const ids = (type: string) =>
      docs
        .filter((d) => d.externalRef?.type === type && /^\d+$/.test(d.externalRef.id))
        .map((d) => Number(d.externalRef!.id));
    const pick = async (type: string, sql: string) => {
      const list = ids(type);
      if (!list.length) return;
      const params = type === 'order' ? list.map(String) : list;
      const rows: { id: string; code: string | null }[] = await this.dataSource.query(sql, [
        params,
      ]);
      const byId = new Map(rows.map((r) => [String(r.id), r.code]));
      for (const d of docs) {
        const code = d.externalRef?.type === type ? byId.get(d.externalRef.id) : null;
        if (code) out.set(d.id, code);
      }
    };
    await pick(
      'kido_receipt',
      'SELECT receipt_id AS id, receipt_code AS code FROM inventory_receipts WHERE receipt_id = ANY($1)',
    );
    await pick(
      'kido_issue',
      'SELECT issue_id AS id, issue_code AS code FROM inventory_issues WHERE issue_id = ANY($1)',
    );
    await pick(
      'order',
      `SELECT DISTINCT ON (local_ref) local_ref AS id, context->>'documentCode' AS code FROM inventory_platform_ops
        WHERE kind = 'order_ship' AND local_ref = ANY($1::text[]) ORDER BY local_ref, id DESC`,
    );
    for (const d of docs)
      if (d.externalRef?.type === 'kido_transfer') out.set(d.id, d.externalRef.id);
    return out;
  }

  /** Mã phiếu dự kiến cho form (không giữ chỗ). */
  nextNumber(kind: string) {
    if (!['receipt', 'issue', 'transfer'].includes(kind))
      throw new BadRequestException('Loại phiếu không hợp lệ');
    return this.docNumbers.peek(kind as DocumentKind).then((code) => ({ code }));
  }

  private summary(
    d: Doc,
    ctx: Awaited<ReturnType<WarehouseOpsService['context']>>,
    code?: string | null,
  ) {
    const wh = d.sourceWarehouseId ?? d.targetWarehouseId;
    const target = d.sourceWarehouseId && d.targetWarehouseId ? d.targetWarehouseId : null;
    return {
      id: d.id,
      documentNo: d.documentNo,
      type: d.type,
      typeLabel: typeLabel(d.type),
      status: d.status,
      warehouseId: wh ? (ctx.whLocal.get(wh) ?? null) : null,
      warehouseName: wh ? (ctx.whName.get(wh) ?? null) : null,
      targetWarehouseId: target ? (ctx.whLocal.get(target) ?? null) : null,
      targetWarehouseName: target ? (ctx.whName.get(target) ?? null) : null,
      occurredAt: d.occurredAt,
      code: code ?? null,
      reasonCode: d.reasonCode,
      note: d.note,
      /** Diễn giải: ghi chú chứng từ bỏ tiền tố "<số phiếu> · ". */
      description:
        code && d.note?.startsWith(`${code} · `) ? d.note.slice(code.length + 3) : d.note,
      externalRef: d.externalRef ?? null,
      reversalOfDocumentId: d.reversalOfDocumentId ?? null,
    };
  }

  private async productNames(ids: (number | null)[]) {
    const list = [...new Set(ids.filter((x): x is number => Number.isInteger(x)))];
    const out = new Map<number, { productName: string | null; detailName: string | null }>();
    if (!list.length) return out;
    const rows: {
      product_detail_id: number | string;
      detail_name: string | null;
      product_name: string | null;
    }[] = await this.dataSource.query(
      `SELECT d.product_detail_id, d.name AS detail_name, p.product_name FROM product_details d
         LEFT JOIN products p ON p.product_id = d.product_id WHERE d.product_detail_id = ANY($1)`,
      [list],
    );
    for (const r of rows)
      out.set(Number(r.product_detail_id), {
        productName: r.product_name ?? null,
        detailName: r.detail_name ?? null,
      });
    return out;
  }

  private nameOf(
    names: Map<number, { productName: string | null; detailName: string | null }>,
    pid: number | null,
  ) {
    return (pid != null && names.get(pid)) || { productName: null, detailName: null };
  }

  private async batchNumbers(ids: (string | null | undefined)[]) {
    const out = new Map<string, string>();
    for (const id of [...new Set(ids.filter((x): x is string => Boolean(x)))]) {
      try {
        out.set(id, (await this.client.get<Batch>(`/v1/batches/${id}`)).batchNumber);
      } catch {
        /* bỏ qua */
      }
    }
    return out;
  }

  /** Nguồn nhập của lô: dòng phiếu nhập (link meta hoặc số lô RI-<id>) → phiếu → NCC. */
  private async batchSource(batch: Batch) {
    const [link]: { receipt_item_id: string | null }[] = await this.dataSource.query(
      `SELECT meta->>'receiptItemId' AS receipt_item_id FROM inventory_platform_links WHERE kind = 'batch' AND platform_id = $1`,
      [batch.id],
    );
    const itemId = Number(link?.receipt_item_id) || receiptItemIdOfBatch(batch.batchNumber);
    if (!itemId) return null;
    const [r]: {
      item_id: number;
      quantity: number | string;
      unit_cost: string | null;
      receipt_id: number | string;
      receipt_code: string | null;
      receipt_date: Date | string | null;
      supplier_id: string | null;
      supplier_name: string | null;
    }[] = await this.dataSource.query(
      `SELECT i.item_id, i.quantity, i.unit_cost, r.receipt_id, r.receipt_code, r.receipt_date, s.supplier_id, s.supplier_name
         FROM inventory_receipt_items i JOIN inventory_receipts r ON r.receipt_id = i.receipt_id
         LEFT JOIN suppliers s ON s.supplier_id = r.supplier_id WHERE i.item_id = $1`,
      [itemId],
    );
    if (!r) return null;
    return {
      receiptId: Number(r.receipt_id),
      receiptCode: r.receipt_code,
      receivedAt: r.receipt_date,
      supplierId: r.supplier_id ?? null,
      supplierName: r.supplier_name ?? null,
      quantity: Number(r.quantity),
      unitCost: toNum(r.unit_cost),
    };
  }

  private async orderRows(ids: number[]) {
    if (!ids.length) return [];
    const rows: OrderRow[] = await this.dataSource.query(
      `SELECT o.id AS order_id, o.status, o.created_at, o.updated_at, o.recipient_name AS full_name, o.recipient_phone AS phone_number,
                COALESCE(c.email, u.email) AS email
         FROM orders o
         LEFT JOIN customers c ON c.id = o.customer_id
         LEFT JOIN users u ON u.user_id = o.user_id WHERE o.id = ANY($1) ORDER BY o.id`,
      [ids],
    );
    return rows.map((o) => ({
      orderId: Number(o.order_id),
      orderCode: `#${o.order_id}`,
      status: o.status,
      customerName: o.full_name ?? o.email ?? null,
      phone: o.phone_number ?? null,
      createdAt: o.created_at,
      shippedAt: ['Shipping', 'Delivered', 'Completed'].includes(o.status) ? o.updated_at : null,
    }));
  }

  private stocktakeHeader(s: Stocktake, ctx: Awaited<ReturnType<WarehouseOpsService['context']>>) {
    return {
      id: s.id,
      stocktakeNo: s.stocktakeNo,
      status: s.status,
      statusLabel: STOCKTAKE_STATUS_LABELS[s.status] ?? s.status,
      warehouseId: ctx.whLocal.get(s.warehouseId) ?? null,
      warehouseName: ctx.whName.get(s.warehouseId) ?? null,
      freeze: s.freezeMode === 'BLOCK_MOVEMENTS',
      scopeType: s.scopeType,
      note: s.note ?? null,
      createdAt: s.createdAt,
      startedAt: s.snapshotAt ?? null,
      submittedAt: s.submittedAt ?? null,
      completedAt: s.completedAt ?? null,
      cancelledAt: s.cancelledAt ?? null,
      adjustmentDocumentId: s.adjustmentDocumentId ?? null,
      summary: s.summary ?? null,
    };
  }

  private async stocktakeView(s: Stocktake, actor: OpActor) {
    const ctx = await this.context();
    const canApprove = actor.permissions.includes('inventory.stocktake.approve');
    const blind = !canApprove;
    const lines: StocktakeLine[] = s.lines ?? [];
    const names = await this.productNames(lines.map((l) => productDetailIdOf(l.sku)));
    const batchNos = await this.batchNumbers(lines.map((l) => l.batchId));
    return {
      ...this.stocktakeHeader(s, ctx),
      canApprove,
      blind,
      lines: lines.map((l) => {
        const pid = productDetailIdOf(l.sku);
        return maskStocktakeLine(
          {
            lineId: l.id,
            lineNo: l.lineNo,
            productDetailId: pid,
            ...this.nameOf(names, pid),
            batchId: l.batchId ?? null,
            batchNumber: (l.batchId && batchNos.get(l.batchId)) || null,
            fromSnapshot: Boolean(l.fromSnapshot),
            expectedQuantity: toNum(l.systemQuantity),
            countedQuantity: toNum(l.countedQuantity),
            difference: toNum(l.difference),
          },
          blind,
        );
      }),
    };
  }

  private async refreshFromMovements(movements: Movement[] | undefined) {
    const keys: StockKey[] = [];
    const ctx = await this.context();
    for (const m of movements ?? []) {
      const variantId = productDetailIdOf(m.sku);
      const warehouseId = ctx.whLocal.get(m.warehouseId);
      if (variantId != null && warehouseId != null) keys.push({ variantId, warehouseId });
    }
    if (keys.length) await this.readModel.refresh(keys).catch(() => undefined);
  }
}

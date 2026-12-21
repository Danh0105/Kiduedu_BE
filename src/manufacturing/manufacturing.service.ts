import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InventoryPlatformLinksService } from 'src/inventory-platform/inventory-platform-links.service';
import { ManufacturingClient } from './manufacturing.client';
import {
  ApproveBomDto,
  BomListQueryDto,
  CreateBomDto,
  CreateOrderDto,
  FinishOrderDto,
  ItemQueryDto,
  OrderListQueryDto,
  RejectBomDto,
  UpdateBomDto,
} from './manufacturing.dto';

/** Trưởng phòng R&D: lập công thức, tạo / phát hành lệnh sản xuất. */
export const RD_ROLE = 'RD';
/** Nhân viên R&D (kỹ thuật): xem công thức đã duyệt, thực hiện lệnh sản xuất trên dây chuyền. */
export const RD_STAFF_ROLE = 'RD_STAFF';
/** Danh mục gốc đánh dấu vật tư; sản phẩm thuộc danh mục này (và danh mục con) là vật tư, vẫn đăng bán được. */
export const MATERIAL_CATEGORY_NAME = 'Vật tư';

const MATERIAL_CATEGORIES = `
  WITH RECURSIVE mat AS (
    SELECT category_id FROM categories WHERE parent_category_id IS NULL AND category_name = $1
    UNION ALL
    SELECT c.category_id FROM categories c JOIN mat ON c.parent_category_id = mat.category_id
  )`;

export interface ItemView {
  variantId: number;
  productId: number;
  productName: string;
  variantName: string;
  barcode: string | null;
  unit: { code: string; name: string; allowsFraction: boolean } | null;
  isMaterial: boolean;
  /** Vật tư do R&D đề xuất (null = vật tư thường). Chỉ có ở danh sách chọn (items). */
  proposal?: { id: number; status: string } | null;
}

export interface RemoteMaterial {
  itemId: string;
  required: string;
  issued: string;
  pending: string;
  remaining: string;
}

export interface RemoteOperation {
  id: string;
  orderId: string;
  kind: string;
  status: string;
  lines: { itemId: string; quantity: string }[];
  goodQuantity: string | null;
  scrapQuantity: string | null;
  error: unknown;
  createdAt: string;
  postedAt: string | null;
}

export interface RemoteOrder {
  id: string;
  code: string;
  bomId: string;
  outputItemId: string;
  plannedQuantity: string;
  goodQuantity: string;
  scrapQuantity: string;
  materialWarehouseId: string;
  outputWarehouseId: string;
  note: string | null;
  status: string;
  materials?: RemoteMaterial[];
  operations?: RemoteOperation[];
}

export interface RemoteBom {
  id: string;
  code: string;
  revision: number;
  name: string;
  outputItemId: string;
  outputQuantity: string;
  status: string;
  createdBy: string | null;
  submittedBy: string | null;
  submittedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
  lines?: { lineNo: number; itemId: string; quantity: string; scrapPercent: string }[];
}

/** "12@kidoedu-be" (X-Actor-Id@app) → 12. */
export function actorUserId(actor: string | null | undefined): number | null {
  const m = /^(\d+)@/.exec(actor ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * Công thức (BOM) cho manufacturing.kidoedu.edu.vn. Dữ liệu công thức nằm ở manufacturing-services;
 * BE đổi phân loại sản phẩm (product_details) ↔ mặt hàng kho (Inventory Platform) và gắn tên người dùng.
 */
@Injectable()
export class ManufacturingService {
  constructor(
    private readonly db: DataSource,
    private readonly client: ManufacturingClient,
    private readonly links: InventoryPlatformLinksService,
  ) {}

  async items(q: ItemQueryDto) {
    const params: unknown[] = [MATERIAL_CATEGORY_NAME];
    // Vật tư đề xuất bị trả lại không còn được chọn.
    const where = ['d.deleted_at IS NULL', "(mp.status IS NULL OR mp.status <> 'REJECTED')"];
    if (q.kind === 'material') where.push('p.category_id IN (SELECT category_id FROM mat)');
    if (q.keyword?.trim()) {
      params.push('%' + q.keyword.trim().replace(/[\\%_]/g, (c) => '\\' + c) + '%');
      where.push(
        `(p.product_name ILIKE $${params.length} OR d.name ILIKE $${params.length} OR d.barcode ILIKE $${params.length})`,
      );
    }
    const from = `FROM product_details d JOIN products p ON p.product_id = d.product_id
      LEFT JOIN product_units u ON u.unit_id = d.unit_id
      LEFT JOIN material_proposals mp ON mp.product_detail_id = d.product_detail_id WHERE ${where.join(' AND ')}`;
    const [{ total }] = await this.db.query(
      `${MATERIAL_CATEGORIES} SELECT count(*)::int AS total ${from}`,
      params,
    );
    const rows = await this.db.query(
      `${MATERIAL_CATEGORIES} SELECT ${ITEM_COLUMNS}, mp.id AS proposal_id, mp.status AS proposal_status ${from}
       ORDER BY p.product_name, d.product_detail_id LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`,
      params,
    );
    return {
      data: rows.map((r: any) => ({
        ...itemView(r),
        proposal: r.proposal_id ? { id: Number(r.proposal_id), status: r.proposal_status } : null,
      })),
      total,
      page: q.page,
      limit: q.limit,
    };
  }

  async list(q: BomListQueryDto) {
    const page = await this.client.get<{ data: RemoteBom[]; page: unknown }>('/v1/boms', {
      status: q.status,
      code: q.code,
      cursor: q.cursor,
      limit: q.limit,
    });
    return { data: await this.present(page.data), page: page.page };
  }

  async get(id: string) {
    return this.one(await this.client.get<RemoteBom>(`/v1/boms/${enc(id)}`));
  }

  async create(dto: CreateBomDto, actor: number) {
    const body = {
      code: dto.code ?? `CT-${dto.outputVariantId}`,
      name: dto.name.trim(),
      outputItemId: await this.outputItem(dto.outputVariantId),
      outputQuantity: dto.outputQuantity,
      lines: await this.lineItems(dto.lines),
    };
    return this.one(await this.client.post<RemoteBom>('/v1/boms', body, actor));
  }

  async update(id: string, dto: UpdateBomDto, actor: number) {
    const body: Record<string, unknown> = {};
    if (dto.name !== undefined) body.name = dto.name.trim();
    if (dto.outputVariantId !== undefined)
      body.outputItemId = await this.outputItem(dto.outputVariantId);
    if (dto.outputQuantity !== undefined) body.outputQuantity = dto.outputQuantity;
    if (dto.lines !== undefined) body.lines = await this.lineItems(dto.lines);
    if (!Object.keys(body).length) throw new BadRequestException('Không có gì để sửa');
    return this.one(await this.client.patch<RemoteBom>(`/v1/boms/${enc(id)}`, body, actor));
  }

  async submit(id: string, actor: number) {
    return this.one(await this.client.post<RemoteBom>(`/v1/boms/${enc(id)}/submit`, {}, actor));
  }

  async revise(id: string, actor: number) {
    return this.one(await this.client.post<RemoteBom>(`/v1/boms/${enc(id)}/revisions`, {}, actor));
  }

  /** Duyệt công thức R&D đã gửi; ADMIN có thể chỉnh % hao hụt từng dòng (dto.lines) trong cùng bước. */
  async approve(id: string, dto: ApproveBomDto, actor: number) {
    const bom = await this.client.get<RemoteBom>(`/v1/boms/${enc(id)}`);
    // Admin chỉ duyệt công thức R&D đã gửi; không kích hoạt thẳng bản nháp.
    if (bom.status !== 'PENDING_APPROVAL')
      throw new BadRequestException('Chỉ duyệt được công thức đang chờ duyệt');
    const body = {
      ...(dto.note ? { note: dto.note } : {}),
      ...(dto.lines?.length
        ? {
            lineAdjustments: dto.lines.map((l) => ({
              lineNo: l.lineNo,
              scrapPercent: l.scrapPercent,
            })),
          }
        : {}),
    };
    return this.one(await this.client.post<RemoteBom>(`/v1/boms/${enc(id)}/activate`, body, actor));
  }

  async reject(id: string, dto: RejectBomDto, actor: number) {
    return this.one(
      await this.client.post<RemoteBom>(
        `/v1/boms/${enc(id)}/reject`,
        { note: dto.note.trim() },
        actor,
      ),
    );
  }

  // ---------------- kho ----------------

  async warehouses() {
    const rows: { warehouse_id: number; warehouse_code: string; warehouse_name: string }[] =
      await this.db.query(
        'SELECT warehouse_id, warehouse_code, warehouse_name FROM warehouses ORDER BY warehouse_id',
      );
    return rows.map((w) => ({
      id: Number(w.warehouse_id),
      code: w.warehouse_code,
      name: w.warehouse_name,
    }));
  }

  // ---------------- lệnh sản xuất ----------------

  async orders(q: OrderListQueryDto) {
    const page = await this.client.get<{ data: RemoteOrder[]; page: unknown }>(
      '/v1/production-orders',
      {
        status: q.status,
        cursor: q.cursor,
        limit: q.limit,
      },
    );
    return { data: await this.presentOrders(page.data), page: page.page };
  }

  async order(id: string) {
    const order = await this.client.get<RemoteOrder>(`/v1/production-orders/${enc(id)}`);
    const [view] = await this.presentOrders([order]);
    const bom = await this.client.get<RemoteBom>(`/v1/boms/${enc(order.bomId)}`);
    return {
      ...view,
      bom: {
        id: bom.id,
        code: bom.code,
        revision: bom.revision,
        name: bom.name,
        outputQuantity: bom.outputQuantity,
      },
    };
  }

  /** Nhu cầu vật tư so với tồn khả dụng ở kho xuất (chỉ khi lệnh đã phát hành). */
  async availability(id: string) {
    const res = await this.client.get<{
      orderId: string;
      sufficient: boolean;
      data: (RemoteMaterial & { available: string; shortage: string })[];
    }>(`/v1/production-orders/${enc(id)}/availability`);
    const item = await this.itemLookup(res.data.map((m) => m.itemId));
    return { ...res, data: res.data.map((m) => ({ ...m, item: item(m.itemId) })) };
  }

  /** code (tuỳ chọn): mã lệnh cố định, service chặn trùng → gọi lại không tạo lệnh thứ hai. */
  async createOrder(dto: CreateOrderDto, actor: number, code?: string) {
    const body = {
      ...(code ? { code } : {}),
      bomId: dto.bomId,
      plannedQuantity: dto.plannedQuantity,
      materialWarehouseId: await this.warehouse(dto.materialWarehouseId),
      outputWarehouseId: await this.warehouse(dto.outputWarehouseId),
      ...(dto.note?.trim() ? { note: dto.note.trim() } : {}),
    };
    return this.orderResult(
      await this.client.post<RemoteOrder>('/v1/production-orders', body, actor),
    );
  }

  /** release | cancel */
  async orderAction(id: string, action: 'release' | 'cancel', actor: number) {
    return this.orderResult(
      await this.client.post<RemoteOrder>(`/v1/production-orders/${enc(id)}/${action}`, {}, actor),
    );
  }

  /**
   * Bắt đầu sản xuất: xuất toàn bộ vật tư theo định mức thành MỘT phiếu xuất.
   * Thiếu vật tư → 409 kèm danh sách thiếu, không gọi kho. Gọi lại khi đã xuất → trả lệnh hiện tại.
   */
  async start(id: string, actor: number) {
    const order = await this.client.get<RemoteOrder>(`/v1/production-orders/${enc(id)}`);
    const issued = (order.operations ?? []).some(
      (op) => op.kind === 'MATERIAL_ISSUE' && (op.status === 'POSTED' || op.status === 'PENDING'),
    );
    if (issued || order.status === 'IN_PROGRESS') return this.order(id);
    if (order.status !== 'RELEASED')
      throw new ConflictException('Chỉ bắt đầu được lệnh đã phát hành');
    const availability = await this.availability(id);
    if (!availability.sufficient) {
      throw new ConflictException({
        statusCode: 409,
        code: 'MATERIAL_SHORTAGE',
        message: 'Thiếu vật tư, cần nhập kho trước khi bắt đầu sản xuất',
        details: availability.data.filter((m) => Number(m.shortage) > 0),
      });
    }
    await this.client.post(`/v1/production-orders/${enc(id)}/material-issues`, {}, actor);
    return this.order(id);
  }

  /**
   * Hoàn thành: nhập thành phẩm thực tế thành MỘT phiếu nhập rồi đóng lệnh.
   * Gọi lại sau khi đã nhập (ví dụ bước đóng lệnh lỗi) không tạo phiếu nhập thứ hai.
   */
  async finish(id: string, dto: FinishOrderDto, actor: number) {
    const order = await this.client.get<RemoteOrder>(`/v1/production-orders/${enc(id)}`);
    if (order.status === 'COMPLETED') return this.order(id);
    if (order.status !== 'IN_PROGRESS')
      throw new ConflictException('Lệnh chưa bắt đầu sản xuất hoặc vật tư đang ghi kho');
    const received = (order.operations ?? []).some(
      (op) =>
        op.kind === 'PRODUCTION_OUTPUT' &&
        (op.status === 'POSTED' || op.status === 'PENDING') &&
        Number(op.goodQuantity) > 0,
    );
    if (!received) {
      await this.client.post(
        `/v1/production-orders/${enc(id)}/outputs`,
        {
          goodQuantity: dto.goodQuantity,
          scrapQuantity: dto.scrapQuantity ?? '0',
          batch: {
            batchNumber: dto.batchNumber,
            ...(dto.manufacturedOn ? { manufacturedOn: dto.manufacturedOn } : {}),
            ...(dto.expiresOn ? { expiresOn: dto.expiresOn } : {}),
          },
          allowOver: true,
        },
        actor,
      );
    }
    await this.client.post(`/v1/production-orders/${enc(id)}/complete`, {}, actor);
    return this.order(id);
  }

  private async warehouse(localId: number): Promise<string> {
    const [w] = await this.db.query('SELECT 1 FROM warehouses WHERE warehouse_id = $1', [localId]);
    if (!w) throw new BadRequestException(`Kho ${localId} không tồn tại`);
    return this.links.ensureWarehouse(localId);
  }

  private async orderResult(order: RemoteOrder) {
    return (await this.presentOrders([order]))[0];
  }

  private async operationResult(op: RemoteOperation) {
    const item = await this.itemLookup(op.lines.map((l) => l.itemId));
    return { ...op, lines: op.lines.map((l) => ({ ...l, item: item(l.itemId) })) };
  }

  private async presentOrders(orders: RemoteOrder[]) {
    const item = await this.itemLookup(
      orders.flatMap((o) => [
        o.outputItemId,
        ...(o.materials ?? []).map((m) => m.itemId),
        ...(o.operations ?? []).flatMap((op) => op.lines.map((l) => l.itemId)),
      ]),
    );
    const whIds = [...new Set(orders.flatMap((o) => [o.materialWarehouseId, o.outputWarehouseId]))];
    const wh = new Map<string, { id: number; name: string } | null>();
    if (whIds.length) {
      const links: { local_id: string; platform_id: string; warehouse_name: string | null }[] =
        await this.db.query(
          `SELECT l.local_id, l.platform_id, w.warehouse_name FROM inventory_platform_links l
          LEFT JOIN warehouses w ON w.warehouse_id = l.local_id
         WHERE l.kind = 'warehouse' AND l.platform_id = ANY($1::text[])`,
          [whIds],
        );
      for (const l of links)
        wh.set(l.platform_id, { id: Number(l.local_id), name: l.warehouse_name ?? '' });
    }
    return orders.map((o) => ({
      ...o,
      output: item(o.outputItemId),
      materialWarehouse: wh.get(o.materialWarehouseId) ?? null,
      outputWarehouse: wh.get(o.outputWarehouseId) ?? null,
      ...(o.materials
        ? { materials: o.materials.map((m) => ({ ...m, item: item(m.itemId) })) }
        : {}),
      ...(o.operations
        ? {
            operations: o.operations.map((op) => ({
              ...op,
              lines: op.lines.map((l) => ({ ...l, item: item(l.itemId) })),
            })),
          }
        : {}),
    }));
  }

  // ---------------- helpers ----------------

  private async outputItem(variantId: number): Promise<string> {
    await this.variants([variantId], false);
    return this.links.ensureVariant(variantId);
  }

  private async lineItems(lines: CreateBomDto['lines']) {
    const ids = lines.map((l) => l.variantId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Một vật tư bị lặp trong công thức');
    await this.variants(ids, true);
    const out: { itemId: string; quantity: string; scrapPercent?: string }[] = [];
    for (const l of lines) {
      out.push({
        itemId: await this.links.ensureVariant(l.variantId),
        quantity: l.quantity,
        ...(l.scrapPercent ? { scrapPercent: l.scrapPercent } : {}),
      });
    }
    return out;
  }

  /** Kiểm phân loại tồn tại (và là vật tư nếu materialOnly). */
  async variants(ids: number[], materialOnly: boolean): Promise<Map<number, ItemView>> {
    const rows: any[] = await this.db.query(
      `${MATERIAL_CATEGORIES} SELECT ${ITEM_COLUMNS} FROM product_details d JOIN products p ON p.product_id = d.product_id
       LEFT JOIN product_units u ON u.unit_id = d.unit_id WHERE d.product_detail_id = ANY($2::int[]) AND d.deleted_at IS NULL`,
      [MATERIAL_CATEGORY_NAME, ids],
    );
    const map = new Map<number, ItemView>(rows.map((r) => [Number(r.variant_id), itemView(r)]));
    const missing = ids.filter((id) => !map.has(id));
    if (missing.length)
      throw new BadRequestException(`Không tìm thấy phân loại sản phẩm: ${missing.join(', ')}`);
    if (materialOnly) {
      const notMaterial = ids.map((id) => map.get(id)!).filter((v) => !v.isMaterial);
      if (notMaterial.length) {
        throw new BadRequestException(
          `Chỉ dùng sản phẩm thuộc danh mục "${MATERIAL_CATEGORY_NAME}" làm vật tư: ${notMaterial.map((v) => v.productName).join(', ')}`,
        );
      }
    }
    return map;
  }

  /** Mặt hàng kho (uuid) → phân loại sản phẩm, qua bảng inventory_platform_links. */
  private async itemLookup(rawIds: string[]): Promise<(itemId: string) => ItemView | null> {
    const itemIds = [...new Set(rawIds)];
    const variantOf = new Map<string, number>();
    if (itemIds.length) {
      const links: { local_id: string; platform_id: string }[] = await this.db.query(
        `SELECT local_id, platform_id FROM inventory_platform_links WHERE kind = 'variant' AND platform_id = ANY($1::text[])`,
        [itemIds],
      );
      for (const l of links) variantOf.set(l.platform_id, Number(l.local_id));
    }
    const variantIds = [...new Set(variantOf.values())];
    const views = new Map<number, ItemView>();
    if (variantIds.length) {
      const rows: any[] = await this.db.query(
        `${MATERIAL_CATEGORIES} SELECT ${ITEM_COLUMNS} FROM product_details d JOIN products p ON p.product_id = d.product_id
         LEFT JOIN product_units u ON u.unit_id = d.unit_id WHERE d.product_detail_id = ANY($2::int[])`,
        [MATERIAL_CATEGORY_NAME, variantIds],
      );
      for (const r of rows) views.set(Number(r.variant_id), itemView(r));
    }
    return (itemId: string) => {
      const v = variantOf.get(itemId);
      return (v !== undefined && views.get(v)) || null;
    };
  }

  private async one(bom: RemoteBom) {
    return (await this.present([bom]))[0];
  }

  /** Gắn thông tin sản phẩm (theo mặt hàng kho) và tên người tạo / gửi / duyệt. */
  private async present(boms: RemoteBom[]) {
    const item = await this.itemLookup(
      boms.flatMap((b) => [b.outputItemId, ...(b.lines ?? []).map((l) => l.itemId)]),
    );

    const userIds = [
      ...new Set(
        boms
          .flatMap((b) => [b.createdBy, b.submittedBy, b.reviewedBy].map(actorUserId))
          .filter((x): x is number => x !== null),
      ),
    ];
    const names = new Map<number, string>();
    if (userIds.length) {
      const users: { user_id: number; username: string }[] = await this.db.query(
        'SELECT user_id, username FROM users WHERE user_id = ANY($1::int[])',
        [userIds],
      );
      for (const u of users) names.set(Number(u.user_id), u.username);
    }
    const who = (actor: string | null) => {
      const id = actorUserId(actor);
      return id === null ? null : { id, name: names.get(id) ?? null };
    };

    return boms.map((b) => ({
      id: b.id,
      code: b.code,
      revision: b.revision,
      name: b.name,
      status: b.status,
      outputItemId: b.outputItemId,
      output: item(b.outputItemId),
      outputQuantity: b.outputQuantity,
      ...(b.lines
        ? {
            lines: b.lines.map((l) => ({
              lineNo: l.lineNo,
              itemId: l.itemId,
              item: item(l.itemId),
              quantity: l.quantity,
              scrapPercent: l.scrapPercent,
            })),
          }
        : {}),
      createdBy: who(b.createdBy),
      submittedBy: who(b.submittedBy),
      submittedAt: b.submittedAt,
      reviewedBy: who(b.reviewedBy),
      reviewedAt: b.reviewedAt,
      reviewNote: b.reviewNote,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    }));
  }
}

const ITEM_COLUMNS = `d.product_detail_id AS variant_id, d.name AS variant_name, d.barcode, p.product_id, p.product_name,
  u.code AS unit_code, u.name AS unit_name, u.allows_fraction,
  (p.category_id IN (SELECT category_id FROM mat)) AS is_material`;

function itemView(r: any): ItemView {
  return {
    variantId: Number(r.variant_id),
    productId: Number(r.product_id),
    productName: r.product_name,
    variantName: r.variant_name,
    barcode: r.barcode ?? null,
    unit: r.unit_code
      ? { code: r.unit_code, name: r.unit_name, allowsFraction: Boolean(r.allows_fraction) }
      : null,
    isMaterial: Boolean(r.is_material),
  };
}

const enc = (id: string) => encodeURIComponent(id);

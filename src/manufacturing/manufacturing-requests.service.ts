import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RealtimePublisher, ROOM } from 'src/realtime/realtime.publisher';
import {
  ApproveBomDto,
  CreateRequestDto,
  RequestCreateOrderDto,
  RequestListQueryDto,
} from './manufacturing.dto';
import { ManufacturingService, RD_ROLE } from './manufacturing.service';

export const REQUEST_EVENTS = {
  created: 'manufacturing.request.created',
  cancelled: 'manufacturing.request.cancelled',
} as const;

interface RequestRow {
  id: number;
  status: string;
  output_variant_id: number;
  planned_quantity: string;
  material_warehouse_id: number;
  output_warehouse_id: number;
  note: string | null;
  bom_id: string | null;
  order_id: string | null;
  created_by: number;
  cancel_reason: string | null;
  created_at: Date;
  updated_at: Date;
  product_id: number | null;
  product_name: string | null;
  variant_name: string | null;
  material_warehouse_name: string | null;
  output_warehouse_name: string | null;
  created_by_name: string | null;
}

const SELECT_REQUEST = `SELECT r.*, d.product_id, p.product_name, d.name AS variant_name,
    wm.warehouse_name AS material_warehouse_name, wo.warehouse_name AS output_warehouse_name,
    u.username AS created_by_name
  FROM manufacturing_requests r
  LEFT JOIN product_details d ON d.product_detail_id = r.output_variant_id
  LEFT JOIN products p ON p.product_id = d.product_id
  LEFT JOIN warehouses wm ON wm.warehouse_id = r.material_warehouse_id
  LEFT JOIN warehouses wo ON wo.warehouse_id = r.output_warehouse_id
  LEFT JOIN users u ON u.user_id = r.created_by`;

/** numeric(20,6) "10.500000" → "10.5" (chuỗi thập phân gửi manufacturing-services). */
export const trimDecimal = (v: string) => (v.includes('.') ? v.replace(/\.?0+$/, '') : v);

function view(r: RequestRow) {
  return {
    id: Number(r.id),
    status: r.status,
    item: {
      variantId: Number(r.output_variant_id),
      productId: r.product_id === null ? null : Number(r.product_id),
      productName: r.product_name,
      variantName: r.variant_name,
    },
    plannedQuantity: trimDecimal(String(r.planned_quantity)),
    materialWarehouse: { id: Number(r.material_warehouse_id), name: r.material_warehouse_name },
    outputWarehouse: { id: Number(r.output_warehouse_id), name: r.output_warehouse_name },
    note: r.note,
    bomId: r.bom_id,
    orderId: r.order_id,
    createdBy: { id: Number(r.created_by), name: r.created_by_name },
    cancelReason: r.cancel_reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/**
 * Lệnh cho sản phẩm CHƯA có công thức (logic riêng Kidoedu, manufacturing-services không biết):
 * ADMIN tạo → WAITING_BOM, RD nhận thông báo → RD lập công thức → ADMIN duyệt → BE tạo lệnh (DRAFT)
 * từ mọi yêu cầu đang chờ cùng thành phẩm → ORDERED. ADMIN triển khai (release) như lệnh thường.
 */
@Injectable()
export class ManufacturingRequestsService {
  private readonly logger = new Logger(ManufacturingRequestsService.name);

  constructor(
    private readonly db: DataSource,
    private readonly manufacturing: ManufacturingService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async create(dto: CreateRequestDto, actor: number) {
    await this.manufacturing.variants([dto.variantId], false);
    const whs: { warehouse_id: number }[] = await this.db.query(
      'SELECT warehouse_id FROM warehouses WHERE warehouse_id = ANY($1::int[])',
      [[dto.materialWarehouseId, dto.outputWarehouseId]],
    );
    for (const id of [dto.materialWarehouseId, dto.outputWarehouseId])
      if (!whs.some((w) => Number(w.warehouse_id) === id))
        throw new BadRequestException(`Kho ${id} không tồn tại`);
    const [row]: { id: number }[] = await this.db.query(
      `INSERT INTO manufacturing_requests (output_variant_id, planned_quantity, material_warehouse_id, output_warehouse_id, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        dto.variantId,
        dto.plannedQuantity,
        dto.materialWarehouseId,
        dto.outputWarehouseId,
        dto.note?.trim() || null,
        actor,
      ],
    );
    const request = await this.get(row.id);
    await this.notifyRd(REQUEST_EVENTS.created, request);
    return request;
  }

  async list(q: RequestListQueryDto) {
    const params: unknown[] = [];
    let filter = '';
    if (q.status) {
      params.push(q.status);
      filter = 'WHERE r.status = $1';
    }
    const [{ total }]: { total: number }[] = await this.db.query(
      `SELECT count(*)::int AS total FROM manufacturing_requests r ${filter}`,
      params,
    );
    const rows: RequestRow[] = await this.db.query(
      `${SELECT_REQUEST} ${filter} ORDER BY r.id DESC LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`,
      params,
    );
    return { data: rows.map(view), total, page: q.page, limit: q.limit };
  }

  async summary() {
    const [{ n }]: { n: number }[] = await this.db.query(
      "SELECT count(*)::int AS n FROM manufacturing_requests WHERE status = 'WAITING_BOM'",
    );
    return { waitingBom: Number(n) };
  }

  async get(id: number) {
    const [row]: RequestRow[] = await this.db.query(`${SELECT_REQUEST} WHERE r.id = $1`, [id]);
    if (!row) throw new NotFoundException('Không tìm thấy yêu cầu sản xuất');
    return view(row);
  }

  async cancel(id: number, reason: string, actor: number) {
    // CTE: TypeORM trả [rows, count] cho UPDATE thô.
    const updated: unknown[] = await this.db.query(
      `WITH u AS (UPDATE manufacturing_requests SET status = 'CANCELLED', cancelled_by = $2, cancel_reason = $3, updated_at = now()
        WHERE id = $1 AND status = 'WAITING_BOM' RETURNING id) SELECT id FROM u`,
      [id, actor, reason.trim()],
    );
    if (!updated.length) {
      await this.get(id);
      throw new ConflictException('Chỉ huỷ được yêu cầu đang chờ công thức');
    }
    const request = await this.get(id);
    await this.notifyRd(REQUEST_EVENTS.cancelled, request);
    return request;
  }

  /** POST boms kèm requestId: yêu cầu còn chờ và thành phẩm của công thức phải trùng. */
  async assertForBom(requestId: number, outputVariantId: number) {
    const request = await this.get(requestId);
    if (request.status !== 'WAITING_BOM')
      throw new ConflictException('Yêu cầu không còn chờ công thức');
    if (request.item.variantId !== outputVariantId)
      throw new BadRequestException('Thành phẩm của công thức phải trùng thành phẩm của yêu cầu');
  }

  async linkBom(requestId: number, bomId: string) {
    await this.db.query(
      "UPDATE manufacturing_requests SET bom_id = $2, updated_at = now() WHERE id = $1 AND status = 'WAITING_BOM'",
      [requestId, bomId],
    );
  }

  /**
   * Duyệt công thức rồi tạo lệnh cho mọi yêu cầu đang chờ cùng thành phẩm.
   * Tạo lệnh lỗi không làm hỏng việc duyệt: yêu cầu giữ WAITING_BOM (đã gắn công thức), ADMIN bấm "Tạo lệnh".
   */
  async approveBom(id: string, dto: ApproveBomDto, actor: number) {
    const bom = await this.manufacturing.approve(id, dto, actor);
    const variantId = bom.output?.variantId;
    const orders: { requestId: number; orderId: string }[] = [];
    const failedRequests: { requestId: number; message: string }[] = [];
    if (variantId) {
      const waiting: { id: number }[] = await this.db.query(
        "SELECT id FROM manufacturing_requests WHERE status = 'WAITING_BOM' AND output_variant_id = $1 ORDER BY id",
        [variantId],
      );
      for (const { id: requestId } of waiting) {
        try {
          const orderId = await this.convert(Number(requestId), bom.id, actor);
          if (orderId) orders.push({ requestId: Number(requestId), orderId });
        } catch (error) {
          const message = (error as Error).message;
          this.logger.warn(
            `Yêu cầu ${requestId}: không tạo được lệnh từ công thức ${bom.id}: ${message}`,
          );
          await this.linkBom(Number(requestId), bom.id);
          failedRequests.push({ requestId: Number(requestId), message });
        }
      }
    }
    return { ...bom, orders, failedRequests };
  }

  /** Thử lại tạo lệnh (ADMIN) từ công thức đã gắn hoặc công thức chỉ định. */
  async createOrder(id: number, dto: RequestCreateOrderDto, actor: number) {
    const request = await this.get(id);
    if (request.status !== 'WAITING_BOM')
      throw new ConflictException('Yêu cầu không còn chờ công thức');
    const bomId = dto.bomId ?? request.bomId;
    if (!bomId) throw new ConflictException('Yêu cầu chưa có công thức đang áp dụng');
    await this.convert(id, bomId, actor);
    return this.get(id);
  }

  /**
   * Khoá dòng yêu cầu rồi tạo lệnh ở manufacturing-services với mã cố định YC-<id>:
   * hai lần gọi song song chạy tuần tự, gọi lại sau lỗi không tạo lệnh thứ hai (service chặn trùng mã).
   * Trả null nếu yêu cầu không còn chờ.
   */
  private async convert(id: number, bomId: string, actor: number): Promise<string | null> {
    return this.db.transaction(async (m) => {
      const [r]: RequestRow[] = await m.query(
        'SELECT * FROM manufacturing_requests WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!r || r.status !== 'WAITING_BOM') return null;
      const order = await this.manufacturing.createOrder(
        {
          bomId,
          plannedQuantity: trimDecimal(String(r.planned_quantity)),
          materialWarehouseId: Number(r.material_warehouse_id),
          outputWarehouseId: Number(r.output_warehouse_id),
          ...(r.note ? { note: r.note } : {}),
        },
        actor,
        `YC-${id}`,
      );
      await m.query(
        "UPDATE manufacturing_requests SET status = 'ORDERED', bom_id = $2, order_id = $3, updated_at = now() WHERE id = $1",
        [id, bomId, order.id],
      );
      return order.id;
    });
  }

  /** Gửi cho từng tài khoản RD (phòng user:<id>); lỗi realtime không ảnh hưởng nghiệp vụ. */
  private async notifyRd(event: string, request: ReturnType<typeof view>) {
    try {
      const users: { user_id: number }[] = await this.db.query(
        'SELECT u.user_id FROM users u JOIN roles r ON r.id = u.role_id WHERE upper(r.name) = $1',
        [RD_ROLE],
      );
      await this.realtime.publish(
        event,
        users.map((u) => ROOM.user(Number(u.user_id))),
        {
          requestId: request.id,
          variantId: request.item.variantId,
          productName: request.item.productName,
        },
      );
    } catch (error) {
      this.logger.warn(`Không gửi được ${event}: ${(error as Error).message}`);
    }
  }
}

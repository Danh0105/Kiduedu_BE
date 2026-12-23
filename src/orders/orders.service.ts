import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';

import { Order, legacyShippingAddress } from './entities/order.entity';
import type { ConfirmOrderItemDto } from './dto/confirm-order.dto';
import { OrderItem } from './entities/order-item.entity';
import { OrderStatus } from './order-status.enum';
import { canTransition } from './order-transition.rule';
import { AdminActivityService } from '../admin/admin-activity.service';
import { AdminAction } from 'src/admin/action.enum';
import { AdminModule } from 'src/admin/module.enum';
import { Request } from 'express';
import { InventoryService } from 'src/inventory/inventory.service';
import { InventoryReceipt } from 'src/inventory-receipt/entities/inventory-receipt.entity';
import { InventoryReceiptItem } from 'src/inventory-receipt/entities/inventory-receipt-item.entity';
import { ProductVariantInventory } from 'src/inventory/entities/product-variant-inventory.entity';
import { InventoryPlatformService } from 'src/inventory-platform/inventory-platform.service';
import { listShortages } from './stock-shortage';
/** Lô còn tồn của một SKU (inventory_batches + kho của phiếu nhập). */
interface BatchStockRow {
  batch_id: number;
  unit_cost: string | number;
  remaining_quantity: number;
  warehouse_id: number | null;
}

export interface AvailableBatchRow extends BatchStockRow {
  warehouse_name: string | null;
}

/** Giá vốn ('cost' trong product_detail_prices) có hiệu lực tại ngày đặt của đơn o, dòng oi. */
const COST_AT_ORDER_DATE = `
  LEFT JOIN LATERAL (
    SELECT c.price FROM product_detail_prices c
     WHERE c.product_detail_id = oi.product_detail_id AND c.price_type = 'cost'
       AND c.start_at <= o.order_date AND (c.end_at IS NULL OR c.end_at > o.order_date)
     ORDER BY c.start_at DESC
     LIMIT 1
  ) cost ON true`;

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly ordersRepo: Repository<Order>,

    private readonly inventoryService: InventoryService,

    private readonly dataSource: DataSource,

    private readonly adminActivityService: AdminActivityService,

    private readonly platform: InventoryPlatformService,
  ) {}

  // ===============================
  // UPDATE STATUS + INVENTORY FLOW
  // ===============================
  async updateStatus(
    id: number,
    nextStatus: OrderStatus,
    adminId: number,
    req?: Request,
  ): Promise<Order> {
    if (nextStatus === OrderStatus.Cancelled) await this.assertNoActiveShipment(id);
    if (this.platform.enabled) return this.updateStatusPlatform(id, nextStatus, adminId, req);
    let prevStatus: OrderStatus;

    const updatedOrder = await this.dataSource.transaction(async (manager) => {
      const order = await manager.getRepository(Order).findOne({
        where: { id },
        relations: { items: { variant: true } },
      });

      if (!order) {
        throw new NotFoundException('Order not found');
      }

      prevStatus = order.status as OrderStatus;

      if (!canTransition(prevStatus, nextStatus)) {
        throw new BadRequestException(`Không thể chuyển đơn từ ${prevStatus} sang ${nextStatus}`);
      }

      // ===============================
      // CONFIRMED → CANCELLED : HOÀN TỒN
      // ===============================
      if (prevStatus === OrderStatus.Confirmed && nextStatus === OrderStatus.Cancelled) {
        await this.inventoryService.create(
          {
            type: 'import',
            date: new Date(),
            supplierId: null,
            referenceNo: `ORDER-${order.id}`,
            note: 'Hoàn tồn do huỷ đơn hàng',
            items: order.items.map((i) => ({
              variantId: i.variant!.productDetailId,
              quantity: i.quantity,
              unitCost: i.pricePerUnit,
            })),
          },
          manager,
        );
      }

      // ===============================
      // ADMIN ACTIVITY LOG (SAU TRANSACTION)
      // ===============================
      await this.adminActivityService.log({
        adminId: adminId,
        action: AdminAction.CHANGE_STATUS,
        module: AdminModule.ORDER,
        targetId: id,
        description: `Đổi trạng thái đơn #${id}: ${prevStatus} → ${nextStatus}`,
        req,
      });
      order.status = nextStatus;
      return manager.getRepository(Order).save(order);
    });
    return updatedOrder;
  }

  /**
   * INVENTORY_PROVIDER=platform: stock is deducted when the order moves Confirmed -> Shipping (export on the
   * Inventory Platform); Pending/Confirmed -> Cancelled touches no stock (except orders confirmed before cutover).
   */
  private async updateStatusPlatform(
    id: number,
    nextStatus: OrderStatus,
    adminId: number,
    req?: Request,
  ): Promise<Order> {
    const current = await this.ordersRepo.findOne({ where: { id } });
    if (!current) throw new NotFoundException('Order not found');
    const prevStatus = current.status as OrderStatus;
    if (!canTransition(prevStatus, nextStatus)) {
      throw new BadRequestException(`Không thể chuyển đơn từ ${prevStatus} sang ${nextStatus}`);
    }
    const mode = await this.platform.changeOrderStatus(id, prevStatus, nextStatus, adminId ?? null);
    if (mode === 'plain') {
      await this.dataSource.transaction(async (manager) => {
        const order = await manager.getRepository(Order).findOne({
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!order) throw new NotFoundException('Order not found');
        if (order.status !== prevStatus) {
          throw new BadRequestException(
            `Không thể chuyển đơn từ ${order.status} sang ${nextStatus}`,
          );
        }
        await this.platform.assertNoPendingOrderOp(manager, id);
        if (nextStatus === OrderStatus.Cancelled) await this.platform.clearAllocations(manager, id);
        order.status = nextStatus;
        await manager.getRepository(Order).save(order);
      });
    }
    await this.adminActivityService.log({
      adminId: adminId,
      action: AdminAction.CHANGE_STATUS,
      module: AdminModule.ORDER,
      targetId: id,
      description: `Đổi trạng thái đơn #${id}: ${prevStatus} → ${nextStatus}`,
      req,
    });
    return this.ordersRepo.findOneOrFail({
      where: { id },
      relations: { items: { variant: true } },
    });
  }

  /** Huỷ đơn khi vận đơn còn chạy thì shipper vẫn tới lấy hàng: phải huỷ vận đơn trước. */
  private async assertNoActiveShipment(orderId: number) {
    const active: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM shipments WHERE order_id = $1 AND status <> 'cancel' LIMIT 1`,
      [orderId],
    );
    if (active.length) throw new BadRequestException('Hãy huỷ vận đơn GHN trước khi huỷ đơn hàng');
  }

  // ===============================
  // PHIẾU XUẤT KHO
  // ===============================
  private async createExportReceipt(manager: EntityManager, order: Order) {
    const receipt = manager.getRepository(InventoryReceipt).create({
      receiptCode: `XK-${order.id}-${Date.now()}`,
      receiptDate: new Date(),
      supplierId: null,
      referenceNo: `ORDER-${order.id}`,
      note: 'Xuất kho theo đơn hàng',
      totalAmount: 0,
    });

    const saved = await manager.getRepository(InventoryReceipt).save(receipt);

    let total = 0;

    const items = order.items.map((item) => {
      const lineTotal = item.quantity * item.pricePerUnit;
      total += lineTotal;
      if (!item.variant) {
        throw new BadRequestException(`OrderItem thiếu variant (orderId=${order.id})`);
      }

      return manager.getRepository(InventoryReceiptItem).create({
        receiptId: saved.receiptId,
        variantId: item.variant.productDetailId,
        quantity: item.quantity,
        unitCost: item.pricePerUnit,
        lineTotal,
      });
    });

    await manager.getRepository(InventoryReceiptItem).save(items);

    saved.totalAmount = total;
    await manager.getRepository(InventoryReceipt).save(saved);
  }

  // ===============================
  // PHIẾU NHẬP KHO (HOÀN TỒN)
  // ===============================
  private async createRestoreReceipt(manager: EntityManager, order: Order) {
    const receipt = manager.getRepository(InventoryReceipt).create({
      receiptCode: `NT-${order.id}-${Date.now()}`,
      receiptDate: new Date(),
      supplierId: null,
      referenceNo: `ORDER-${order.id}`,
      note: 'Hoàn tồn do huỷ đơn hàng',
      totalAmount: 0,
    });

    const saved = await manager.getRepository(InventoryReceipt).save(receipt);

    let total = 0;

    const items = order.items.map((item) => {
      const lineTotal = item.quantity * item.pricePerUnit;
      total += lineTotal;
      if (!item.variant) {
        throw new BadRequestException(`OrderItem thiếu variant (orderId=${order.id})`);
      }

      return manager.getRepository(InventoryReceiptItem).create({
        receiptId: saved.receiptId,
        variantId: item.variant.productDetailId,
        quantity: item.quantity,
        unitCost: item.pricePerUnit,
        lineTotal,
      });
    });

    await manager.getRepository(InventoryReceiptItem).save(items);

    saved.totalAmount = total;
    await manager.getRepository(InventoryReceipt).save(saved);
  }
  async findAllPaginated(
    page = 1,
    limit = 20,
    filters?: {
      status?: string;
      paymentStatus?: string;
      fromDate?: string;
      toDate?: string;
      minTotal?: number;
      maxTotal?: number;
      q?: string;
    },
  ) {
    const qb = this.ordersRepo
      .createQueryBuilder('o')
      .leftJoin('o.user', 'u')
      .leftJoin('o.customer', 'c')
      .leftJoin('o.items', 'oi')
      .leftJoin('oi.variant', 'v')
      .leftJoin('v.product', 'pr')
      .select([
        'o.id',
        'o.subtotal',
        'o.discountAmount',
        'o.totalAmount',
        'o.status',
        'o.paymentMethod',
        'o.paymentStatus',
        'o.orderDate',
        'o.recipientName',
        'o.recipientPhone',
        'o.fullAddress',
        'o.ward',
        'o.district',
        'o.city',
        'o.taxInformationId',
        'o.invoiceBuyerType',
        'o.invoiceName',
        'o.invoiceTaxCode',
        'o.invoiceAddress',
        'o.invoiceEmail',
        'o.invoiceBuyerName',

        'u.user_id',
        'u.username',
        'u.email',

        'c.id',
        'c.fullName',
        'c.phone',
        'c.email',
        'c.customerType',

        'oi.id',
        'oi.quantity',
        'oi.pricePerUnit',
        'oi.discountAmount',
        'oi.totalAmount',

        'v.productDetailId',
        'v.name',

        'pr.productId',
        'pr.productName',
        'pr.image',
      ])
      .orderBy('o.orderDate', 'DESC');

    /* ================= FILTER ================= */

    if (filters?.status) {
      qb.andWhere('o.status = :status', { status: filters.status });
    }

    if (filters?.paymentStatus) {
      qb.andWhere('o.paymentStatus = :paymentStatus', {
        paymentStatus: filters.paymentStatus,
      });
    }

    if (filters?.fromDate) {
      qb.andWhere('o.orderDate >= :fromDate', {
        fromDate: filters.fromDate,
      });
    }

    if (filters?.toDate) {
      qb.andWhere('o.orderDate <= :toDate', {
        toDate: filters.toDate,
      });
    }

    if (filters?.minTotal) {
      qb.andWhere('o.subtotal >= :minTotal', {
        minTotal: filters.minTotal,
      });
    }

    if (filters?.maxTotal) {
      qb.andWhere('o.subtotal <= :maxTotal', {
        maxTotal: filters.maxTotal,
      });
    }

    if (filters?.q) {
      qb.andWhere(
        `(CAST(o.id AS TEXT) ILIKE :q OR c.fullName ILIKE :q OR c.phone ILIKE :q OR o.recipientName ILIKE :q OR o.recipientPhone ILIKE :q OR o.invoiceTaxCode ILIKE :q OR o.invoiceName ILIKE :q OR u.username ILIKE :q OR u.email ILIKE :q)`,
        { q: `%${filters.q}%` },
      );
    }

    /* ================= PAGINATION ================= */

    qb.skip((page - 1) * limit).take(limit);

    const [orders, total] = await qb.getManyAndCount();

    /* ================= MAP RESPONSE ================= */

    const mapped = orders.map((order) => ({
      id: order.id,
      orderId: order.id,
      subtotal: order.subtotal,
      discountAmount: order.discountAmount,
      totalAmount: order.totalAmount,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      orderDate: order.orderDate,

      customer: order.customer
        ? {
            id: order.customer.id,
            fullName: order.customer.fullName,
            phone: order.customer.phone,
            email: order.customer.email,
            customerType: order.customer.customerType,
          }
        : null,
      // Giữ shape cũ cho Admin/FE: user.* lấy từ hồ sơ khách.
      user: {
        userId: order.user?.user_id ?? null,
        username: order.user?.username ?? order.customer?.fullName,
        email: order.customer?.email ?? order.user?.email,
        customerType: order.customer?.customerType,

        business:
          order.invoiceBuyerType === 'company'
            ? {
                companyName: order.invoiceName,
                taxId: order.invoiceTaxCode,
                businessEmail: order.invoiceEmail,
              }
            : null,
      },
      recipientName: order.recipientName,
      recipientPhone: order.recipientPhone,
      fullAddress: order.fullAddress,
      ward: order.ward,
      district: order.district,
      city: order.city,
      invoice: invoiceOf(order),
      /** @deprecated Admin cũ; dùng recipientName / recipientPhone / fullAddress. */
      shippingAddress: legacyShippingAddress(order),
      items: order.items?.map((item) => ({
        id: item.id,
        orderItemId: item.id,
        variantId: item.variant?.productDetailId,
        productId: item.variant?.product?.productId,
        productName: item.variant?.product?.productName,
        variantName: item.variant?.name,
        imageUrl: item.variant?.product?.image ?? null, // ảnh đại diện sản phẩm
        quantity: item.quantity,
        pricePerUnit: item.pricePerUnit,
        discountAmount: item.discountAmount,
        totalAmount: item.totalAmount,
      })),
    }));

    return {
      success: true,
      data: mapped,
      meta: {
        totalItems: total,
        totalPages: Math.ceil(total / limit),
        page,
        limit,
      },
    };
  }
  async findOne(id: number): Promise<Order> {
    const order = await this.ordersRepo.findOne({
      where: { id },
      relations: {
        items: { variant: { product: true } },
        user: true,
        customer: true,
        promotion: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }
  async remove(id: number): Promise<void> {
    const order = await this.findOne(id);

    if (order.status !== OrderStatus.Pending) {
      throw new BadRequestException('Chỉ được xoá đơn hàng ở trạng thái Pending');
    }
    await this.ordersRepo.remove(order);
  }
  async findByCode(code: number): Promise<Order | null> {
    return this.ordersRepo.findOne({
      where: { id: code },
      relations: {
        items: { variant: { product: true } },
        user: true,
        customer: true,
      },
    });
  }

  shortages() {
    return listShortages(this.dataSource);
  }

  async getOverview() {
    const result = await this.ordersRepo
      .createQueryBuilder('o')
      .select([
        'COUNT(o.id) as "totalOrders"',
        `SUM(CASE WHEN o.status = 'Completed' THEN o.total_amount ELSE 0 END) as "totalRevenue"`,
        `COUNT(CASE WHEN o.status = 'Completed' THEN 1 END) as "completedOrders"`,
        'SUM(o.discount_amount) as "totalDiscount"',
      ])
      .getRawOne<{
        totalOrders: string | null;
        totalRevenue: string | null;
        completedOrders: string | null;
        totalDiscount: string | null;
      }>();

    const totalOrders = Number(result?.totalOrders || 0);
    const completedOrders = Number(result?.completedOrders || 0);

    return {
      totalRevenue: Number(result?.totalRevenue || 0),
      totalOrders,
      completedOrders,
      successRate: totalOrders === 0 ? 0 : (completedOrders / totalOrders) * 100,
      totalDiscount: Number(result?.totalDiscount || 0),
    };
  }

  async revenueByDate(from?: string, to?: string) {
    return this.ordersRepo
      .createQueryBuilder('o')

      .select(`TO_CHAR(o.orderDate AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`, 'date')

      .addSelect('SUM(o.totalAmount)', 'revenue')

      .addSelect('COUNT(o.id)', 'orders')

      .where('o.status = :status', { status: 'Completed' })

      .andWhere("o.orderDate >= :from AND o.orderDate < :to::date + INTERVAL '1 day'", { from, to })

      .groupBy(`TO_CHAR(o.orderDate AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`)

      .orderBy(`TO_CHAR(o.orderDate AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`, 'ASC')

      .getRawMany();
  }
  /**
   * Giá bán / giá vốn trung bình theo ngày. Giá vốn = giá 'cost' trong product_detail_prices
   * có hiệu lực tại thời điểm đặt đơn (không lưu trong order_items).
   */
  async priceChart(from?: string, to?: string) {
    return this.dataSource.query<
      { date: string; avgSellPrice: string | null; avgCostPrice: string | null }[]
    >(
      `SELECT DATE(o.order_date) AS date,
              AVG(oi.price_per_unit) AS "avgSellPrice",
              AVG(cost.price) AS "avgCostPrice"
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         ${COST_AT_ORDER_DATE}
        WHERE o.status = 'Completed'
          AND o.order_date >= $1 AND o.order_date < $2::date + INTERVAL '1 day'
        GROUP BY DATE(o.order_date)
        ORDER BY DATE(o.order_date) ASC`,
      [from, to],
    );
  }

  /** Lợi nhuận theo sản phẩm = thành tiền dòng (đã trừ giảm giá) - số lượng × giá vốn tại ngày đặt. */
  async profitByProduct(from?: string, to?: string) {
    return this.dataSource.query<
      {
        productId: number;
        product: string;
        sold: string;
        revenue: string;
        cost: string;
        profit: string;
      }[]
    >(
      `SELECT p.product_id AS "productId",
              p.product_name AS product,
              SUM(oi.quantity) AS sold,
              SUM(oi.total_amount) AS revenue,
              SUM(oi.quantity * COALESCE(cost.price, 0)) AS cost,
              SUM(oi.total_amount - oi.quantity * COALESCE(cost.price, 0)) AS profit
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         JOIN product_details pv ON pv.product_detail_id = oi.product_detail_id
         JOIN products p ON p.product_id = pv.product_id
         ${COST_AT_ORDER_DATE}
        WHERE o.status = 'Completed'
          AND ($1::date IS NULL OR o.order_date >= $1::date)
          AND ($2::date IS NULL OR o.order_date < $2::date + INTERVAL '1 day')
        GROUP BY p.product_id, p.product_name
        ORDER BY profit DESC`,
      [from || null, to || null],
    );
  }
  async orderByStatus() {
    return this.ordersRepo
      .createQueryBuilder('o')
      .select('o.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('o.status')
      .getRawMany();
  }
  async paymentMethodStats() {
    return this.ordersRepo
      .createQueryBuilder('o')
      .select('o.paymentMethod', 'method')
      .addSelect('COUNT(*)', 'count')
      .groupBy('o.paymentMethod')
      .getRawMany();
  }
  async confirmOrder(orderId: number, items: ConfirmOrderItemDto[]) {
    if (this.platform.enabled) return this.platform.confirmOrder(orderId, items);
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('Chọn lô cho các sản phẩm trong đơn hàng.');
    }
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.findOne(Order, {
        where: { id: orderId },
        loadEagerRelations: false,
        lock: { mode: 'pessimistic_write' },
      });

      if (!order) {
        throw new NotFoundException('Không tìm thấy đơn hàng');
      }

      if (order.status !== OrderStatus.Pending) {
        throw new BadRequestException('Đơn đã xử lý');
      }

      const required = new Map<number, number>();
      for (const line of await manager.findBy(OrderItem, { orderId })) {
        if (!line.variantId)
          throw new BadRequestException('Đơn hàng có sản phẩm chưa chọn biến thể.');
        required.set(line.variantId, (required.get(line.variantId) ?? 0) + line.quantity);
      }
      const requested = new Map<number, number>();
      for (const item of items) {
        if (
          !item ||
          !Number.isInteger(item.variantId) ||
          !Number.isInteger(item.quantity) ||
          item.quantity < 1
        ) {
          throw new BadRequestException('Biến thể hoặc số lượng xác nhận không hợp lệ.');
        }
        requested.set(item.variantId, (requested.get(item.variantId) ?? 0) + item.quantity);
      }
      if (
        required.size !== requested.size ||
        [...required].some(([id, qty]) => requested.get(id) !== qty)
      ) {
        throw new BadRequestException('Sản phẩm và số lượng phải khớp với đơn hàng.');
      }

      let warehouseId: number | null = null;
      const allocated: {
        variantId: number;
        quantity: number;
        batchId: number;
        unitCost: number;
      }[] = [];

      for (const { variantId, quantity, batchId, unitCost } of [...items].sort(
        (left, right) =>
          left.variantId - right.variantId ||
          Number(left.batchId ?? 0) - Number(right.batchId ?? 0),
      )) {
        const useBatchId = batchId != null;
        const lookup = useBatchId ? Number(batchId) : Number(unitCost);
        if (!Number.isFinite(lookup) || (useBatchId && (!Number.isInteger(lookup) || lookup < 1))) {
          throw new BadRequestException('Lô hàng đã chọn không hợp lệ.');
        }
        const [batch]: BatchStockRow[] = await manager.query(
          `SELECT b.batch_id, b.unit_cost, b.remaining_quantity, receipt.warehouse_id
           FROM inventory_batches b
           LEFT JOIN inventory_receipt_items item ON item.item_id = b.receipt_item_id
           LEFT JOIN inventory_receipts receipt ON receipt.receipt_id = item.receipt_id
           WHERE b.product_detail_id = $1 AND ${useBatchId ? 'b.batch_id' : 'b.unit_cost'} = $2
           AND b.remaining_quantity > 0
           ORDER BY b.created_at ASC, b.batch_id ASC LIMIT 1 FOR UPDATE OF b`,
          [variantId, lookup],
        );
        if (!batch || Number(batch.remaining_quantity) < quantity) {
          throw new BadRequestException(`Lô đã chọn không đủ tồn cho biến thể ${variantId}.`);
        }
        const matchingLine = allocated.find((line) => line.variantId === variantId);
        if (matchingLine && matchingLine.batchId !== batch.batch_id) {
          throw new BadRequestException('Các dòng của cùng biến thể phải dùng cùng một lô.');
        }
        let batchWarehouseId = Number(batch.warehouse_id) || null;
        if (!batchWarehouseId) {
          const stocks = await manager.findBy(ProductVariantInventory, { variantId });
          if (stocks.length !== 1) {
            throw new BadRequestException(
              'Lô cũ thiếu thông tin kho. Hãy chọn lô xác định được kho.',
            );
          }
          batchWarehouseId = stocks[0].warehouseId;
        }
        warehouseId ??= batchWarehouseId;
        if (warehouseId !== batchWarehouseId) {
          throw new BadRequestException('Hãy chọn các lô thuộc cùng một kho.');
        }

        await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [warehouseId, variantId]);
        const stock = await manager.findOne(ProductVariantInventory, {
          where: { warehouseId, variantId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!stock || stock.stockQuantity < quantity) {
          throw new BadRequestException(
            `Kho của lô đã chọn không đủ tồn cho biến thể ${variantId}.`,
          );
        }
        stock.stockQuantity -= quantity;
        await manager.save(stock);

        await manager.query(
          'UPDATE inventory_batches SET remaining_quantity = remaining_quantity - $1 WHERE batch_id = $2',
          [quantity, batch.batch_id],
        );
        allocated.push({
          variantId,
          quantity,
          batchId: batch.batch_id,
          unitCost: Number(batch.unit_cost),
        });
      }
      if (!warehouseId) {
        throw new BadRequestException('Không xác định được warehouse');
      }
      const receipt = manager.create(InventoryReceipt, {
        receiptCode: `PXK-${order.id}-${Date.now()}`,
        receiptDate: new Date(),
        type: 'export',
        supplierId: null,
        warehouseId: warehouseId,
        referenceNo: `ORDER-${order.id}`,
        note: 'Xuất kho theo đơn hàng',
        totalAmount: 0,
      });

      const savedReceipt = await manager.save(receipt);

      let totalAmount = 0;

      /* ===============================
         2. Xử lý từng sản phẩm
      =============================== */

      for (const { variantId, unitCost, quantity, batchId } of allocated) {
        /* ---------- ghi lô đã xuất cho dòng đơn (giá vốn không lưu ở đơn) ---------- */

        await manager.query(
          'UPDATE order_items SET batch_id = $1 WHERE order_id = $2 AND product_detail_id = $3',
          [batchId, orderId, variantId],
        );

        /* ---------- tạo receipt item ---------- */

        const lineTotal = quantity * unitCost;

        const receiptItem = manager.create(InventoryReceiptItem, {
          receiptId: savedReceipt.receiptId,
          variantId: variantId,
          quantity: quantity,
          unitCost: unitCost,
          lineTotal: lineTotal,
        });

        await manager.save(receiptItem);

        totalAmount += lineTotal;
      }

      /* ===============================
         3. update tổng tiền phiếu
      =============================== */

      savedReceipt.totalAmount = totalAmount;
      await manager.save(savedReceipt);

      /* ===============================
         4. update trạng thái đơn
      =============================== */

      order.status = OrderStatus.Confirmed;
      await manager.save(order);

      return {
        message: 'Xác nhận đơn hàng thành công',
        receiptId: savedReceipt.receiptId,
      };
    });
  }
  async getAvailableBatches(
    variantId: number,
  ): Promise<(AvailableBatchRow | Record<string, unknown>)[]> {
    if (this.platform.enabled) return this.platform.availableBatches(variantId);
    return this.dataSource.query<AvailableBatchRow[]>(
      `
      SELECT b.batch_id, b.unit_cost, b.remaining_quantity, receipt.warehouse_id, warehouse.warehouse_name
      FROM inventory_batches b
      LEFT JOIN inventory_receipt_items item ON item.item_id = b.receipt_item_id
      LEFT JOIN inventory_receipts receipt ON receipt.receipt_id = item.receipt_id
      LEFT JOIN warehouses warehouse ON warehouse.warehouse_id = receipt.warehouse_id
      WHERE b.product_detail_id = $1 AND b.remaining_quantity > 0
      ORDER BY b.created_at ASC, b.batch_id ASC
  `,
      [variantId],
    );
  }
}

/** Thông tin xuất hoá đơn đã chụp trên đơn; null = khách không lấy hoá đơn. */
export function invoiceOf(
  o: Pick<
    Order,
    | 'taxInformationId'
    | 'invoiceBuyerType'
    | 'invoiceName'
    | 'invoiceTaxCode'
    | 'invoiceAddress'
    | 'invoiceEmail'
    | 'invoiceBuyerName'
  >,
) {
  if (!o.invoiceName) return null;
  return {
    taxInformationId: o.taxInformationId,
    buyerType: o.invoiceBuyerType,
    name: o.invoiceName,
    taxCode: o.invoiceTaxCode,
    address: o.invoiceAddress,
    email: o.invoiceEmail,
    buyerName: o.invoiceBuyerName,
  };
}

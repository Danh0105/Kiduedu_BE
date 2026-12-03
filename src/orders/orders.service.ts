import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';

import { Order } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { CreateOrderDto } from './dto/create-order.dto';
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
import { CustomerAddressService } from 'src/customer-address/customer-address.service';
import { PaymentMethodsService } from 'src/payment-methods/payment-methods.service';
@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly ordersRepo: Repository<Order>,

    private readonly inventoryService: InventoryService,

    private readonly dataSource: DataSource,

    private readonly adminActivityService: AdminActivityService,

    private readonly platform: InventoryPlatformService,
    private readonly customerAddresses: CustomerAddressService,
    private readonly paymentMethods: PaymentMethodsService,
  ) {}

  // ===============================
  // CREATE ORDER
  // ===============================
  async create(data: CreateOrderDto, customerId?: number): Promise<Order> {
    if (!data.items || data.items.length === 0) {
      throw new BadRequestException('Đơn hàng phải có ít nhất 1 sản phẩm');
    }
    await this.paymentMethods.assertEnabled(data.paymentMethod);
    const skuIds = [...new Set(data.items.map((item) => Number(item.variantId)))];
    const active: { product_detail_id: number }[] = await this.dataSource.query(
      'SELECT product_detail_id FROM product_details WHERE product_detail_id = ANY($1) AND deleted_at IS NULL',
      [skuIds],
    );
    const activeIds = new Set(active.map((row) => Number(row.product_detail_id)));
    const invalid = skuIds.filter((id) => !activeIds.has(id));
    if (invalid.length)
      throw new BadRequestException(`SKU không tồn tại hoặc đã ngừng bán: ${invalid.join(', ')}`);

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(Order);
      const orderItems = manager.getRepository(OrderItem);
      const userId = customerId ?? data.userId;
      const shippingAddress = await this.customerAddresses.resolveOrderAddress(
        manager,
        userId,
        customerId,
        customerId === undefined ? undefined : data.address,
        data.customerAddressId,
      );

      const order = orders.create({
        userId: userId ?? null,
        shippingAddressId: shippingAddress?.addressId ?? null,
        promotionId: data.promotionId ?? null,

        subtotal: 0,
        discountAmount: 0,
        totalAmount: 0,

        status: OrderStatus.Pending,

        paymentMethod: data.paymentMethod ?? 'cod',
        paymentStatus: 'Pending',
      });

      const savedOrder = await orders.save(order);
      const items = data.items.map((item) =>
        orderItems.create({
          orderId: savedOrder.orderId,
          variantId: item.variantId,
          quantity: item.quantity,
          pricePerUnit: item.pricePerUnit,
          attributes: item.attributes ?? {},
        }),
      );

      await orderItems.save(items);
      savedOrder.items = items;
      return savedOrder;
    });
  }

  // ===============================
  // UPDATE STATUS + INVENTORY FLOW
  // ===============================
  async updateStatus(
    id: number,
    nextStatus: OrderStatus,
    adminId: number,
    req: Request,
  ): Promise<Order> {
    if (this.platform.enabled) return this.updateStatusPlatform(id, nextStatus, adminId, req);
    let prevStatus: OrderStatus;

    const updatedOrder = await this.dataSource.transaction(async (manager) => {
      const order = await manager.getRepository(Order).findOne({
        where: { orderId: id },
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
            referenceNo: `ORDER-${order.orderId}`,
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
    req: Request,
  ): Promise<Order> {
    const current = await this.ordersRepo.findOne({ where: { orderId: id } });
    if (!current) throw new NotFoundException('Order not found');
    const prevStatus = current.status as OrderStatus;
    if (!canTransition(prevStatus, nextStatus)) {
      throw new BadRequestException(`Không thể chuyển đơn từ ${prevStatus} sang ${nextStatus}`);
    }
    const mode = await this.platform.changeOrderStatus(id, prevStatus, nextStatus, adminId ?? null);
    if (mode === 'plain') {
      await this.dataSource.transaction(async (manager) => {
        const order = await manager.getRepository(Order).findOne({
          where: { orderId: id },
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
      where: { orderId: id },
      relations: { items: { variant: true } },
    });
  }

  // ===============================
  // PHIẾU XUẤT KHO
  // ===============================
  private async createExportReceipt(manager: EntityManager, order: Order) {
    const receipt = manager.getRepository(InventoryReceipt).create({
      receiptCode: `XK-${order.orderId}-${Date.now()}`,
      receiptDate: new Date(),
      supplierId: 0,
      referenceNo: `ORDER-${order.orderId}`,
      note: 'Xuất kho theo đơn hàng',
      totalAmount: 0,
    });

    const saved = await manager.getRepository(InventoryReceipt).save(receipt);

    let total = 0;

    const items = order.items.map((item) => {
      const lineTotal = item.quantity * item.pricePerUnit;
      total += lineTotal;
      if (!item.variant) {
        throw new BadRequestException(`OrderItem thiếu variant (orderId=${order.orderId})`);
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
      receiptCode: `NT-${order.orderId}-${Date.now()}`,
      receiptDate: new Date(),
      supplierId: 0,
      referenceNo: `ORDER-${order.orderId}`,
      note: 'Hoàn tồn do huỷ đơn hàng',
      totalAmount: 0,
    });

    const saved = await manager.getRepository(InventoryReceipt).save(receipt);

    let total = 0;

    const items = order.items.map((item) => {
      const lineTotal = item.quantity * item.pricePerUnit;
      total += lineTotal;
      if (!item.variant) {
        throw new BadRequestException(`OrderItem thiếu variant (orderId=${order.orderId})`);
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
      .leftJoin('u.profile_business', 'ub') // 🔥 thêm dòng này
      .leftJoin('o.items', 'oi')
      .leftJoin('oi.variant', 'v')
      .leftJoin('v.product', 'pr')
      .leftJoin('o.shippingAddress', 'sa')
      .select([
        'o.orderId',
        'o.subtotal',
        'o.discountAmount',
        'o.totalAmount',
        'o.status',
        'o.paymentMethod',
        'o.paymentStatus',
        'o.orderDate',

        'u.user_id',
        'u.username',
        'u.email',
        'u.customer_type',

        // 🔥 business fields
        'ub.company_name',
        'ub.tax_id',
        'ub.email',

        'oi.orderItemId',
        'oi.quantity',
        'oi.pricePerUnit',

        'v.productDetailId',
        'v.name',

        'pr.productId',
        'pr.productName',
        'pr.image',

        'sa.full_name',
        'sa.phone_number',
        'sa.street',
        'sa.ward',
        'sa.district',
        'sa.city',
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
      qb.andWhere(`(CAST(o.orderId AS TEXT) ILIKE :q OR u.username ILIKE :q OR u.email ILIKE :q)`, {
        q: `%${filters.q}%`,
      });
    }

    /* ================= PAGINATION ================= */

    qb.skip((page - 1) * limit).take(limit);

    const [orders, total] = await qb.getManyAndCount();

    /* ================= MAP RESPONSE ================= */

    const mapped = orders.map((order) => ({
      orderId: order.orderId,
      subtotal: order.subtotal,
      discountAmount: order.discountAmount,
      totalAmount: order.totalAmount,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      orderDate: order.orderDate,

      user: {
        userId: order.user?.user_id,
        username: order.user?.username,
        email: order.user?.email,
        customerType: order.user?.customer_type,

        business:
          order.user?.customer_type === 'business'
            ? {
                companyName: order.user.profile_business?.company_name,
                taxId: order.user.profile_business?.tax_id,
                businessEmail: order.user.profile_business?.email,
              }
            : null,
      },
      shippingAddress: {
        fullName: order.shippingAddress?.full_name,
        phoneNumber: order.shippingAddress?.phone_number,
        street: order.shippingAddress?.street,
        ward: order.shippingAddress?.ward,
        district: order.shippingAddress?.district,
        city: order.shippingAddress?.city,
      },
      items: order.items?.map((item) => ({
        orderItemId: item.orderItemId,
        variantId: item.variant?.productDetailId,
        productId: item.variant?.product?.productId,
        productName: item.variant?.product?.productName,
        variantName: item.variant?.name,
        imageUrl: item.variant?.product?.image ?? null, // ảnh đại diện sản phẩm
        quantity: item.quantity,
        pricePerUnit: item.pricePerUnit,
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
      where: { orderId: id },
      relations: {
        items: { variant: { product: true } },
        user: { profile_business: true },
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
      where: { orderId: code },
      relations: { items: { variant: { product: true } }, shippingAddress: true, user: true },
    });
  }

  async getOverview() {
    const result = await this.ordersRepo
      .createQueryBuilder('o')
      .select([
        'COUNT(o.order_id) as "totalOrders"',
        `SUM(CASE WHEN o.status = 'Completed' THEN o.total_amount ELSE 0 END) as "totalRevenue"`,
        `COUNT(CASE WHEN o.status = 'Completed' THEN 1 END) as "completedOrders"`,
        'SUM(o.discount_amount) as "totalDiscount"',
      ])
      .getRawOne();

    const totalOrders = Number(result.totalOrders || 0);
    const completedOrders = Number(result.completedOrders || 0);

    return {
      totalRevenue: Number(result.totalRevenue || 0),
      totalOrders,
      completedOrders,
      successRate: totalOrders === 0 ? 0 : (completedOrders / totalOrders) * 100,
      totalDiscount: Number(result.totalDiscount || 0),
    };
  }

  async revenueByDate(from: string, to: string) {
    return this.ordersRepo
      .createQueryBuilder('o')

      .select(`TO_CHAR(o.orderDate AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`, 'date')

      .addSelect('SUM(o.totalAmount)', 'revenue')

      .addSelect('COUNT(o.orderId)', 'orders')

      .where('o.status = :status', { status: 'Completed' })

      .andWhere("o.orderDate >= :from AND o.orderDate < :to::date + INTERVAL '1 day'", { from, to })

      .groupBy(`TO_CHAR(o.orderDate AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`)

      .orderBy(`TO_CHAR(o.orderDate AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`, 'ASC')

      .getRawMany();
  }
  async priceChart(from: string, to: string) {
    return this.ordersRepo
      .createQueryBuilder('o')
      .leftJoin('o.items', 'oi')

      .select('DATE(o.orderDate)', 'date')

      .addSelect('AVG(oi.pricePerUnit)', 'avgSellPrice')

      .addSelect('AVG(oi.costPrice)', 'avgCostPrice')

      .where('o.status = :status', { status: 'Completed' })

      .andWhere("o.orderDate >= :from AND o.orderDate < :to::date + INTERVAL '1 day'", { from, to })

      .groupBy('DATE(o.orderDate)')

      .orderBy('DATE(o.orderDate)', 'ASC')

      .getRawMany();
  }
  async profitByProduct(from?: string, to?: string) {
    const qb = this.ordersRepo
      .createQueryBuilder('o')
      .innerJoin('o.items', 'oi')
      .innerJoin('oi.variant', 'pv')
      .innerJoin('pv.product', 'p')

      .select('p.productId', 'productId')
      .addSelect('p.productName', 'product')

      .addSelect('SUM(oi.quantity)', 'sold')

      .addSelect('SUM(oi.quantity * COALESCE(oi.pricePerUnit,0))', 'revenue')

      .addSelect('SUM(oi.quantity * COALESCE(oi.costPrice,0))', 'cost')

      .addSelect(
        'SUM(oi.quantity * (COALESCE(oi.pricePerUnit,0) - COALESCE(oi.costPrice,0)))',
        'profit',
      )

      .where('o.status = :status', { status: 'Completed' })

      .groupBy('p.productId')
      .addGroupBy('p.productName')

      .orderBy('profit', 'DESC');

    return qb.getRawMany();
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
  async confirmOrder(orderId: number, items: any[]) {
    if (this.platform.enabled) return this.platform.confirmOrder(orderId, items);
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('Chọn lô cho các sản phẩm trong đơn hàng.');
    }
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.findOne(Order, {
        where: { orderId },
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
        const [batch] = await manager.query(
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
        receiptCode: `PXK-${order.orderId}-${Date.now()}`,
        receiptDate: new Date(),
        type: 'export',
        supplierId: null,
        warehouseId: warehouseId,
        referenceNo: `ORDER-${order.orderId}`,
        note: 'Xuất kho theo đơn hàng',
        totalAmount: 0,
      });

      const savedReceipt = await manager.save(receipt);

      let totalAmount = 0;

      /* ===============================
         2. Xử lý từng sản phẩm
      =============================== */

      for (const { variantId, unitCost, quantity, batchId } of allocated) {
        /* ---------- lưu cost_price ---------- */

        await manager.query(
          `
        UPDATE order_items
        SET cost_price = $1,
            batch_id = $2
        WHERE order_id = $3
        AND product_detail_id = $4
      `,
          [unitCost, batchId, orderId, variantId],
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
  async getAvailableBatches(variantId: number) {
    if (this.platform.enabled) return this.platform.availableBatches(variantId);
    return this.dataSource.query(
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

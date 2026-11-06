import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  DataSource,
  EntityManager,
} from 'typeorm';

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
@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly ordersRepo: Repository<Order>,

    @InjectRepository(OrderItem)
    private readonly orderItemsRepo: Repository<OrderItem>,

    private readonly inventoryService: InventoryService,

    private readonly dataSource: DataSource,

    private readonly adminActivityService: AdminActivityService,
  ) { }

  // ===============================
  // CREATE ORDER
  // ===============================
  async create(data: CreateOrderDto): Promise<Order> {
    if (!data.items || data.items.length === 0) {
      throw new BadRequestException('Đơn hàng phải có ít nhất 1 sản phẩm');
    }

    const order = this.ordersRepo.create({
      userId: data.userId ?? null,
      promotionId: data.promotionId ?? null,

      subtotal: 0,
      discountAmount: 0,
      totalAmount: 0,

      status: OrderStatus.Pending,

      paymentMethod: data.paymentMethod ?? 'cod',
      paymentStatus:
        data.paymentMethod === 'cod'
          ? 'Pending'
          : 'Pending',
    });


    const savedOrder = await this.ordersRepo.save(order);

    const items = data.items.map((i) =>
      this.orderItemsRepo.create({
        orderId: savedOrder.orderId,
        variantId: i.variantId,
        quantity: i.quantity,
        pricePerUnit: i.pricePerUnit,
        attributes: i.attributes ?? {},
      }),
    );

    await this.orderItemsRepo.save(items);
    savedOrder.items = items;

    return savedOrder;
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

    let prevStatus: OrderStatus;

    const updatedOrder = await this.dataSource.transaction(
      async (manager) => {
        const order = await manager.getRepository(Order).findOne({
          where: { orderId: id },
          relations: ['items', 'items.variant'],
        });

        if (!order) {
          throw new NotFoundException('Order not found');
        }

        prevStatus = order.status as OrderStatus;

        if (!canTransition(prevStatus, nextStatus)) {
          throw new BadRequestException(
            `Không thể chuyển đơn từ ${prevStatus} sang ${nextStatus}`,
          );
        }



        // ===============================
        // CONFIRMED → CANCELLED : HOÀN TỒN
        // ===============================
        if (
          prevStatus === OrderStatus.Confirmed &&
          nextStatus === OrderStatus.Cancelled
        ) {
          await this.inventoryService.create({
            type: "import",
            date: new Date(),
            supplierId: null,
            referenceNo: `ORDER-${order.orderId}`,
            note: "Hoàn tồn do huỷ đơn hàng",
            items: order.items.map((i) => ({
              variantId: i.variant!.variantId,
              quantity: i.quantity,
              unitCost: i.pricePerUnit,
            })),
          });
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
      },
    );
    return updatedOrder;
  }



  // ===============================
  // PHIẾU XUẤT KHO
  // ===============================
  private async createExportReceipt(
    manager: EntityManager,
    order: Order,
  ) {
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
        throw new BadRequestException(
          `OrderItem thiếu variant (orderId=${order.orderId})`,
        );
      }

      return manager.getRepository(InventoryReceiptItem).create({
        receiptId: saved.receiptId,
        variantId: item.variant.variantId,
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
  private async createRestoreReceipt(
    manager: EntityManager,
    order: Order,
  ) {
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
        throw new BadRequestException(
          `OrderItem thiếu variant (orderId=${order.orderId})`,
        );
      }

      return manager.getRepository(InventoryReceiptItem).create({
        receiptId: saved.receiptId,
        variantId: item.variant.variantId,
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
      .leftJoin('u.profileBusiness', 'ub') // 🔥 thêm dòng này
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

        'v.variantId',
        'v.imageUrl',
        'v.variantName',

        'pr.productId',
        'pr.productName',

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
      qb.andWhere(
        `(CAST(o.orderId AS TEXT) ILIKE :q OR u.username ILIKE :q OR u.email ILIKE :q)`,
        { q: `%${filters.q}%` },
      );
    }

    /* ================= PAGINATION ================= */

    qb.skip((page - 1) * limit).take(limit);

    const [orders, total] = await qb.getManyAndCount();

    /* ================= MAP RESPONSE ================= */

    const mapped = orders.map(order => ({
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
              companyName: order.user.profileBusiness?.company_name,
              taxId: order.user.profileBusiness?.tax_id,
              businessEmail: order.user.profileBusiness?.email,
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
      items: order.items?.map(item => ({
        orderItemId: item.orderItemId,
        variantId: item.variant?.variantId,
        productId: item.variant?.product?.productId,
        productName: item.variant?.product?.productName,
        variantName: item.variant?.variantName,
        imageUrl: item.variant?.imageUrl,
        quantity: item.quantity,
        pricePerUnit: item.pricePerUnit,
      })),
    }));
    console.log(orders[0].items[0].variant);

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
      relations: [
        'items',
        'items.variant',
        'items.variant.product',
        'user',
        'user.profileBusiness',
        'promotion',

      ],
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }
  async remove(id: number): Promise<void> {
    const order = await this.findOne(id);

    if (order.status !== OrderStatus.Pending) {
      throw new BadRequestException(
        'Chỉ được xoá đơn hàng ở trạng thái Pending',
      );
    }
    await this.ordersRepo.remove(order);
  }
  async findByCode(code: number): Promise<Order | null> {
    return this.ordersRepo.findOne({
      where: { orderId: code },
      relations: [
        'items',
        'items.variant',
        'items.variant.product',
        'shippingAddress',
        'user',
      ],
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
      successRate:
        totalOrders === 0 ? 0 : (completedOrders / totalOrders) * 100,
      totalDiscount: Number(result.totalDiscount || 0),
    };
  }

  async revenueByDate(from: string, to: string) {

    return this.ordersRepo
      .createQueryBuilder("o")

      .select(
        `TO_CHAR(o.orderDate AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`,
        "date"
      )

      .addSelect("SUM(o.totalAmount)", "revenue")

      .addSelect("COUNT(o.orderId)", "orders")

      .where("o.status = :status", { status: "Completed" })

      .andWhere(
        "o.orderDate >= :from AND o.orderDate < :to::date + INTERVAL '1 day'",
        { from, to }
      )

      .groupBy(
        `TO_CHAR(o.orderDate AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`
      )

      .orderBy(
        `TO_CHAR(o.orderDate AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`,
        "ASC"
      )

      .getRawMany();
  }
  async priceChart(from: string, to: string) {
    return this.ordersRepo
      .createQueryBuilder("o")
      .leftJoin("o.items", "oi")

      .select("DATE(o.orderDate)", "date")

      .addSelect("AVG(oi.pricePerUnit)", "avgSellPrice")

      .addSelect("AVG(oi.costPrice)", "avgCostPrice")

      .where("o.status = :status", { status: "Completed" })

      .andWhere("o.orderDate BETWEEN :from AND :to", { from, to })

      .groupBy("DATE(o.orderDate)")

      .orderBy("DATE(o.orderDate)", "ASC")

      .getRawMany();
  }
  async profitByProduct(from?: string, to?: string) {

    const qb = this.ordersRepo
      .createQueryBuilder("o")
      .innerJoin("o.items", "oi")
      .innerJoin("oi.variant", "pv")
      .innerJoin("pv.product", "p")

      .select("p.productId", "productId")
      .addSelect("p.productName", "product")

      .addSelect("SUM(oi.quantity)", "sold")

      .addSelect(
        "SUM(oi.quantity * COALESCE(oi.pricePerUnit,0))",
        "revenue"
      )

      .addSelect(
        "SUM(oi.quantity * COALESCE(oi.costPrice,0))",
        "cost"
      )

      .addSelect(
        "SUM(oi.quantity * (COALESCE(oi.pricePerUnit,0) - COALESCE(oi.costPrice,0)))",
        "profit"
      )

      .where("o.status = :status", { status: "Completed" })

      .groupBy("p.productId")
      .addGroupBy("p.productName")

      .orderBy("profit", "DESC");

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

    return this.dataSource.transaction(async (manager) => {

      const order = await manager.findOne(Order, {
        where: { orderId },
        relations: ["items", "items.variant"]
      });

      if (!order) {
        throw new NotFoundException("Không tìm thấy đơn hàng");
      }

      if (order.status !== OrderStatus.Pending) {
        throw new BadRequestException("Đơn đã xử lý");
      }

      /* ===============================
         1. Tạo phiếu xuất kho
      =============================== */
      let warehouseId: number | null = null;

      for (const item of items) {
        const stock = await manager.findOne(ProductVariantInventory, {
          where: { variantId: item.variantId },
        });

        if (!stock) {
          throw new BadRequestException(
            `Không tìm thấy tồn kho cho variant ${item.variantId}`,
          );
        }

        if (!warehouseId) {
          warehouseId = stock.warehouseId; // lấy từ item đầu tiên
        }

        // optional: check cùng warehouse
        if (warehouseId !== stock.warehouseId) {
          throw new BadRequestException(
            'Các sản phẩm không cùng warehouse',
          );
        }
      }
      if (!warehouseId) {
        throw new BadRequestException('Không xác định được warehouse');
      }
      const receipt = manager.create(InventoryReceipt, {
        receiptCode: `PXK-${order.orderId}-${Date.now()}`,
        receiptDate: new Date(),
        type: "export",
        supplierId: null,
        warehouseId: warehouseId,
        referenceNo: `ORDER-${order.orderId}`,
        note: "Xuất kho theo đơn hàng",
        totalAmount: 0
      });

      const savedReceipt = await manager.save(receipt);

      let totalAmount = 0;

      /* ===============================
         2. Xử lý từng sản phẩm
      =============================== */

      for (const item of items) {

        const { variantId, unitCost, quantity } = item;

        /* ---------- tìm batch ---------- */

        const batch = await manager.query(`
        SELECT *
        FROM inventory_batches
        WHERE variant_id = $1
        AND unit_cost = $2
        AND remaining_quantity > 0
        ORDER BY created_at ASC
        LIMIT 1
      `, [variantId, unitCost]);

        if (!batch.length) {
          throw new BadRequestException(
            `Không còn tồn kho với giá ${unitCost}`
          );
        }

        const remain = Number(batch[0].remaining_quantity);

        if (remain < quantity) {
          throw new BadRequestException(
            `Không đủ tồn kho cho biến thể ${variantId}`
          );
        }

        /* ---------- trừ batch ---------- */

        await manager.query(`
        UPDATE inventory_batches
        SET remaining_quantity = remaining_quantity - $1
        WHERE batch_id = $2
      `, [quantity, batch[0].batch_id]);

        /* ---------- trừ tồn tổng ---------- */

        await manager.query(`
        UPDATE product_variant_inventory
        SET stock_quantity = stock_quantity - $1,
            safety_stock = safety_stock - $1
        WHERE variant_id = $2
      `, [quantity, variantId]);

        /* ---------- lưu cost_price ---------- */

        await manager.query(`
        UPDATE order_items
        SET cost_price = $1,
            batch_id = $2
        WHERE order_id = $3
        AND variant_id = $4
      `, [
          unitCost,
          batch[0].batch_id,
          orderId,
          variantId
        ]);

        /* ---------- tạo receipt item ---------- */

        const lineTotal = quantity * unitCost;

        const receiptItem = manager.create(InventoryReceiptItem, {
          receiptId: savedReceipt.receiptId,
          variantId: variantId,
          quantity: quantity,
          unitCost: unitCost,
          lineTotal: lineTotal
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
        message: "Xác nhận đơn hàng thành công",
        receiptId: savedReceipt.receiptId
      };

    });
  }
  async getAvailableBatches(variantId: number) {
    return this.dataSource.query(`
      SELECT 
        batch_id,
        unit_cost,
        remaining_quantity
      FROM inventory_batches
      WHERE variant_id = $1
      AND remaining_quantity > 0
      ORDER BY created_at ASC
  `, [variantId]);
  }
}

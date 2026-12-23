import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Order } from 'src/orders/entities/order.entity';
import { OrderStatus } from 'src/orders/order-status.enum';
import { OrdersService } from 'src/orders/orders.service';
import type { CreateShipmentDto, GhnWebhookDto } from './dto/shipping.dto';
import { Shipment } from './entities/shipment.entity';
import { GhnClient, type GhnOrderInput } from './ghn.client';

const MAX_COD = 50_000_000;
/** Shipper chưa cầm hàng, hoặc vận đơn không đi giao: không đổi trạng thái đơn. */
const NOT_PICKED_UP = new Set([
  'ready_to_pick',
  'picking',
  'money_collect_picking',
  'cancel',
  'exception',
]);

@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);

  constructor(
    @InjectRepository(Shipment) private readonly shipments: Repository<Shipment>,
    private readonly db: DataSource,
    private readonly ghn: GhnClient,
    private readonly orders: OrdersService,
  ) {}

  listByOrder(orderId: number) {
    return this.shipments.find({ where: { orderId }, order: { id: 'DESC' } });
  }

  /** Phí thật theo kiện admin vừa cân, chưa tạo vận đơn. */
  async preview(orderId: number, dto: CreateShipmentDto) {
    const order = await this.db.getRepository(Order).findOneBy({ id: orderId });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
    const input = ghnInput(order, dto);
    const result = await this.ghn.preview(input);
    return {
      fee: result.total_fee,
      codAmount: input.codAmount,
      expectedDeliveryTime: result.expected_delivery_time ?? null,
    };
  }

  async create(orderId: number, dto: CreateShipmentDto, adminId: number) {
    return this.db.transaction(async (m) => {
      // Khoá đơn để hai admin bấm cùng lúc không tạo hai vận đơn.
      const order = await m.getRepository(Order).findOne({
        where: { id: orderId },
        loadEagerRelations: false,
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.status !== (OrderStatus.Confirmed as string))
        throw new BadRequestException('Chỉ tạo vận đơn cho đơn đã xác nhận');

      const repo = m.getRepository(Shipment);
      const previous = await repo.findBy({ orderId });
      if (previous.some((s) => s.status !== 'cancel'))
        throw new ConflictException('Đơn này đã có vận đơn GHN');

      // Mã cố định theo số lần đã huỷ: lỗi giữa chừng rồi bấm lại vẫn ra đúng vận đơn cũ.
      const clientOrderCode = `KIDO-${orderId}-${previous.length + 1}`;
      const input = { ...ghnInput(order, dto), clientOrderCode };
      const result = await this.ghn.create(input);
      return repo.save(
        repo.create({
          orderId,
          ghnOrderCode: result.order_code,
          clientOrderCode,
          status: 'ready_to_pick',
          ...input.parcel,
          codAmount: input.codAmount,
          fee: result.total_fee,
          expectedDeliveryTime: result.expected_delivery_time
            ? new Date(result.expected_delivery_time)
            : null,
          createdBy: adminId,
          updatedBy: adminId,
        }),
      );
    });
  }

  async cancel(id: number, reason: string | undefined, adminId: number) {
    const shipment = await this.require(id);
    await this.ghn.cancel(shipment.ghnOrderCode, reason);
    await this.shipments.update(id, {
      status: 'cancel',
      reason: reason ?? null,
      updatedBy: adminId,
    });
    return this.require(id);
  }

  async printUrl(id: number, size: string) {
    const { ghnOrderCode } = await this.require(id);
    return { url: await this.ghn.printUrl(ghnOrderCode, size) };
  }

  /**
   * GHN có thể gửi lặp và gửi lại khi nhận 5xx, nên xử lý phải lặp lại được.
   * Lỗi nghiệp vụ (vd hết tồn) gửi lại cũng vô ích: ghi sync_error cho admin và trả 200.
   */
  async handleWebhook(event: GhnWebhookDto) {
    if (event.ShopID !== this.ghn.shopId) return;
    const shipment = await this.shipments.findOneBy({ ghnOrderCode: event.OrderCode });
    if (!shipment) {
      this.logger.warn(`Webhook GHN cho vận đơn không có trong hệ thống: ${event.OrderCode}`);
      return;
    }
    const time = new Date(event.Time);
    if (shipment.lastEventAt && time < shipment.lastEventAt) return;

    await this.shipments.update(shipment.id, {
      status: event.Status,
      reason: event.Reason || null,
      lastEventAt: time,
      ...(event.TotalFee ? { fee: event.TotalFee } : {}),
    });

    let syncError: string | null;
    try {
      syncError = await this.syncOrder(shipment, event);
    } catch (error) {
      if (!(error instanceof HttpException) || error.getStatus() >= 500) throw error;
      syncError = error.message;
    }
    if (syncError !== shipment.syncError) await this.shipments.update(shipment.id, { syncError });
  }

  /** Shipper đã lấy hàng → Shipping; giao thành công → Completed. Hoàn / thất bại để admin xử lý. */
  private async syncOrder(shipment: Shipment, event: GhnWebhookDto): Promise<string | null> {
    if (NOT_PICKED_UP.has(event.Status)) return null;
    const order = await this.db.getRepository(Order).findOneBy({ id: shipment.orderId });
    if (!order) return null;
    let status = order.status as OrderStatus;
    if (status === OrderStatus.Completed) return null;
    const adminId = shipment.createdBy!; // người tạo vận đơn, để ghi log thao tác

    if (status === OrderStatus.Confirmed) {
      await this.orders.updateStatus(order.id, OrderStatus.Shipping, adminId);
      status = OrderStatus.Shipping;
    }
    if (status !== OrderStatus.Shipping)
      return `GHN báo "${event.Status}" nhưng đơn đang ở trạng thái ${status}`;
    if (event.Status !== 'delivered') return null;
    if (event.PartialReturnCode) return 'GHN giao một phần, cần kiểm tra trước khi hoàn tất đơn';
    await this.orders.updateStatus(order.id, OrderStatus.Completed, adminId);
    return null;
  }

  private async require(id: number) {
    const shipment = await this.shipments.findOneBy({ id });
    if (!shipment) throw new NotFoundException('Không tìm thấy vận đơn');
    return shipment;
  }
}

function ghnInput(order: Order, dto: CreateShipmentDto): GhnOrderInput & { codAmount: number } {
  const { recipientName, recipientPhone, fullAddress, ward, district, city } = order;
  if (!recipientName || !recipientPhone || !fullAddress || !ward || !district || !city)
    throw new BadRequestException('Đơn thiếu tên, SĐT hoặc địa chỉ người nhận');
  const paid = order.paymentStatus === 'Paid';
  if (!paid && order.paymentMethod !== 'cod')
    throw new BadRequestException('Đơn thanh toán online chưa được thanh toán');
  const codAmount = paid ? 0 : Math.round(order.totalAmount);
  if (codAmount > MAX_COD) throw new BadRequestException('GHN chỉ thu hộ tối đa 50.000.000đ');
  return {
    parcel: {
      weightGram: dto.weightGram,
      lengthCm: dto.lengthCm,
      widthCm: dto.widthCm,
      heightCm: dto.heightCm,
    },
    to: {
      name: recipientName,
      phone: recipientPhone,
      address: fullAddress,
      ward,
      district,
      city,
    },
    content: `Đơn hàng KIDO EDU #${order.id}`,
    codAmount,
    requiredNote: dto.requiredNote,
    note: dto.note,
  };
}

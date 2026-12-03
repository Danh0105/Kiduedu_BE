import { Injectable, Logger } from '@nestjs/common';
import {
  DataSource,
  EntityManager,
  EntitySubscriberInterface,
  InsertEvent,
  QueryRunner,
  TransactionCommitEvent,
  TransactionRollbackEvent,
  UpdateEvent,
} from 'typeorm';
import { Order } from 'src/orders/entities/order.entity';
import { RealtimePublisher, ROOM } from './realtime.publisher';
import { eventsForUpdate, ORDER_EVENTS, OrderSnapshot, orderPayload } from './order-events';

type Pending = { event: string; order: OrderSnapshot };

/**
 * Bắt mọi thay đổi của bảng orders đi qua TypeORM (tạo đơn, đổi trạng thái, callback MoMo/VNPay/VietinBank)
 * và gửi realtime SAU KHI transaction commit (rollback thì bỏ). Chỗ nào UPDATE bằng SQL thô thì gọi queueStatus().
 */
@Injectable()
export class OrderRealtimeSubscriber implements EntitySubscriberInterface<Order> {
  private readonly logger = new Logger(OrderRealtimeSubscriber.name);
  private readonly pending = new WeakMap<QueryRunner, Pending[]>();

  constructor(
    dataSource: DataSource,
    private readonly publisher: RealtimePublisher,
  ) {
    dataSource.subscribers.push(this);
  }

  listenTo() {
    return Order;
  }

  private snapshot(
    entity: Partial<Order> & { user?: { user_id?: number } | null },
  ): OrderSnapshot | null {
    if (!entity?.orderId) return null;
    return {
      orderId: Number(entity.orderId),
      userId: entity.userId ?? entity.user?.user_id ?? null,
      status: String(entity.status ?? ''),
      paymentStatus: entity.paymentStatus ?? null,
      paymentMethod: entity.paymentMethod ?? null,
      totalAmount: Number(entity.totalAmount ?? 0),
    };
  }

  private enqueue(queryRunner: QueryRunner | undefined, items: Pending[]) {
    if (!items.length) return;
    if (queryRunner?.isTransactionActive) {
      const list = this.pending.get(queryRunner) ?? [];
      list.push(...items);
      this.pending.set(queryRunner, list);
    } else {
      void this.flush(items);
    }
  }

  private async flush(items: Pending[]) {
    // Gộp: mỗi (đơn, sự kiện) chỉ gửi một lần, lấy trạng thái cuối cùng.
    const last = new Map<string, Pending>();
    for (const item of items) last.set(`${item.order.orderId}:${item.event}`, item);
    for (const { event, order } of last.values()) {
      const rooms = [ROOM.ordersStaff, ...(order.userId ? [ROOM.user(order.userId)] : [])];
      await this.publisher.publish(event, rooms, orderPayload(order));
    }
  }

  afterInsert(event: InsertEvent<Order>) {
    const order = this.snapshot(event.entity);
    if (order) this.enqueue(event.queryRunner, [{ event: ORDER_EVENTS.created, order }]);
  }

  afterUpdate(event: UpdateEvent<Order>) {
    const order = this.snapshot({
      ...(event.databaseEntity ?? {}),
      ...(event.entity ?? {}),
    } as Order);
    if (!order) return;
    const changed = event.updatedColumns.map((column) => column.propertyName);
    this.enqueue(
      event.queryRunner,
      eventsForUpdate(changed, order).map((name) => ({ event: name, order })),
    );
  }

  afterTransactionCommit(event: TransactionCommitEvent) {
    const items = this.pending.get(event.queryRunner);
    if (!items) return;
    this.pending.delete(event.queryRunner);
    void this.flush(items).catch((error: Error) => this.logger.warn(error.message));
  }

  afterTransactionRollback(event: TransactionRollbackEvent) {
    this.pending.delete(event.queryRunner);
  }

  /** Cho chỗ UPDATE orders bằng SQL thô: đọc lại đơn rồi xếp sự kiện đổi trạng thái (gửi sau commit). */
  async queueStatus(manager: EntityManager, orderId: number) {
    const [row] = await manager.query(
      `SELECT order_id, user_id, status, payment_status, payment_method, total_amount
         FROM orders WHERE order_id = $1`,
      [orderId],
    );
    if (!row) return;
    this.enqueue(manager.queryRunner, [
      {
        event: ORDER_EVENTS.statusChanged,
        order: {
          orderId: Number(row.order_id),
          userId: row.user_id == null ? null : Number(row.user_id),
          status: row.status,
          paymentStatus: row.payment_status,
          paymentMethod: row.payment_method,
          totalAmount: Number(row.total_amount),
        },
      },
    ]);
  }
}

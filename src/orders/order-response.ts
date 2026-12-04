import type { Order } from './entities/order.entity';
import type { OrderItem } from './entities/order-item.entity';

/**
 * Giai đoạn chuyển tiếp sau khi đổi khoá chính sang `id`: trả thêm `orderId` / `orderItemId`
 * để FE/Admin cũ chưa đổi vẫn chạy. Bỏ khi FE/Admin đã đọc `id`.
 */
export function withItemAlias<T extends Pick<OrderItem, 'id'>>(item: T) {
  return { ...item, orderItemId: item.id };
}

export function withOrderAlias<T extends Pick<Order, 'id'> & { items?: Pick<OrderItem, 'id'>[] }>(
  order: T,
) {
  return {
    ...order,
    orderId: order.id,
    ...(order.items ? { items: order.items.map(withItemAlias) } : {}),
  };
}

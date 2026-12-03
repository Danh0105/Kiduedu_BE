/** Sự kiện đơn hàng gửi qua realtime (không chứa thông tin cá nhân). */
export const ORDER_EVENTS = {
  created: 'order.created',
  statusChanged: 'order.status_changed',
  paid: 'order.paid',
} as const;

export interface OrderSnapshot {
  orderId: number;
  userId: number | null;
  status: string;
  paymentStatus: string | null;
  paymentMethod: string | null;
  totalAmount: number;
}

export const orderCode = (orderId: number) => 'DH' + String(orderId).padStart(4, '0');

export function orderPayload(o: OrderSnapshot) {
  return {
    orderId: o.orderId,
    code: orderCode(o.orderId),
    userId: o.userId,
    status: o.status,
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod,
    totalAmount: Number(o.totalAmount),
  };
}

/** Sự kiện cần gửi khi một đơn được cập nhật, dựa trên các cột đã đổi. */
export function eventsForUpdate(changed: string[], next: OrderSnapshot) {
  const events: string[] = [];
  if (changed.includes('paymentStatus') && next.paymentStatus === 'Paid')
    events.push(ORDER_EVENTS.paid);
  if (changed.includes('status')) events.push(ORDER_EVENTS.statusChanged);
  return events;
}

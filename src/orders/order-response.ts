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

/**
 * Đơn cho API công khai (trang kết quả thanh toán → hoá đơn). Mã đơn là số tăng dần, đoán được,
 * nên che tên / SĐT, chỉ trả khu vực giao và không trả tài khoản, hồ sơ khách, thông tin hoá đơn VAT.
 */
export function publicOrderView(order: Order) {
  const lastWord = order.recipientName?.trim().split(/\s+/).pop();
  return {
    id: order.id,
    orderId: order.id,
    subtotal: order.subtotal,
    discountAmount: order.discountAmount,
    totalAmount: order.totalAmount,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    orderDate: order.orderDate,
    createdAt: order.createdAt,
    backorderDays: order.backorderDays,
    expectedDeliveryAt: order.expectedDeliveryAt,
    recipientName: lastWord ? `*** ${lastWord}` : null,
    recipientPhone: order.recipientPhone ? `*** ${order.recipientPhone.slice(-3)}` : null,
    fullAddress: [order.ward, order.district, order.city].filter(Boolean).join(', ') || null,
    items: (order.items ?? []).map((item) => ({
      id: item.id,
      orderItemId: item.id,
      quantity: item.quantity,
      pricePerUnit: item.pricePerUnit,
      discountAmount: item.discountAmount,
      totalAmount: item.totalAmount,
      variant: item.variant && {
        variantName: item.variant.name,
        product: item.variant.product && {
          productId: item.variant.product.productId,
          productName: item.variant.product.productName,
          image: item.variant.product.image,
        },
      },
    })),
  };
}

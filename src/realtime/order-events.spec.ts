import { eventsForUpdate, orderPayload } from './order-events';

const order = {
  orderId: 12,
  userId: 5,
  status: 'Confirmed',
  paymentStatus: 'Paid',
  paymentMethod: 'momo',
  totalAmount: 150000,
};

describe('order realtime events', () => {
  it('maps changed columns to events', () => {
    expect(eventsForUpdate(['paymentStatus'], order)).toEqual(['order.paid']);
    expect(eventsForUpdate(['status'], order)).toEqual(['order.status_changed']);
    expect(eventsForUpdate(['status', 'paymentStatus'], order)).toEqual([
      'order.paid',
      'order.status_changed',
    ]);
    expect(eventsForUpdate(['paymentStatus'], { ...order, paymentStatus: 'Failed' })).toEqual([]);
    expect(eventsForUpdate(['transId'], order)).toEqual([]);
  });

  it('builds a payload without personal data', () => {
    expect(orderPayload(order)).toEqual({
      orderId: 12,
      code: 'DH0012',
      userId: 5,
      status: 'Confirmed',
      paymentStatus: 'Paid',
      paymentMethod: 'momo',
      totalAmount: 150000,
    });
  });
});

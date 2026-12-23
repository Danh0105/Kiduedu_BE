import { jest } from '@jest/globals';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import { Order } from 'src/orders/entities/order.entity';
import type { OrdersService } from 'src/orders/orders.service';
import type { CreateShipmentDto, GhnWebhookDto } from './dto/shipping.dto';
import type { Shipment } from './entities/shipment.entity';
import type { GhnClient, GhnOrderInput } from './ghn.client';
import { ShippingQuoteService } from './shipping-quote.service';
import { ShippingService } from './shipping.service';

const box: CreateShipmentDto = { weightGram: 600, lengthCm: 25, widthCm: 20, heightCm: 8 };
const to = { name: 'An', phone: '0912345678', address: 'x', ward: 'w', district: 'd', city: 'c' };

function setup(orderPatch: Partial<Order> = {}, existing: Partial<Shipment>[] = []) {
  const order = Object.assign(new Order(), {
    id: 77,
    status: 'Confirmed',
    paymentMethod: 'cod',
    paymentStatus: 'Pending',
    totalAmount: 285_000,
    recipientName: 'Nguyễn An',
    recipientPhone: '0912345678',
    fullAddress: '12 Nguyễn Huệ, Bến Nghé, Quận 1, TP HCM',
    ward: 'Bến Nghé',
    district: 'Quận 1',
    city: 'TP HCM',
    ...orderPatch,
  });
  const orderRepo = { findOne: jest.fn(async () => order), findOneBy: jest.fn(async () => order) };
  const shipments = {
    findBy: jest.fn(async () => existing),
    findOneBy: jest.fn(async () => existing[0] ?? null),
    create: jest.fn((v: Partial<Shipment>) => v),
    save: jest.fn(async (v: Partial<Shipment>) => ({ id: 1, ...v })),
    update: jest.fn(async (_id: number, _patch: Partial<Shipment>) => undefined),
  };
  const getRepository = (e: unknown) => (e === Order ? orderRepo : shipments);
  const db = {
    getRepository,
    transaction: (run: (m: unknown) => unknown) => run({ getRepository }),
  };
  const ghn = {
    shopId: 9,
    create: jest.fn(async (_input: GhnOrderInput) => ({
      order_code: 'LADFYR',
      total_fee: 20_900,
      expected_delivery_time: null,
    })),
  };
  const updateStatus = jest.fn(async (_id: number, _status: string, _adminId: number) => order);
  const service = new ShippingService(
    shipments as unknown as Repository<Shipment>,
    db as unknown as DataSource,
    ghn as unknown as GhnClient,
    { updateStatus } as unknown as OrdersService,
  );
  return { service, ghn, shipments, updateStatus };
}

const event = (patch: Partial<GhnWebhookDto> = {}): GhnWebhookDto => ({
  ShopID: 9,
  OrderCode: 'LADFYR',
  Type: 'switch_status',
  Status: 'delivered',
  Time: '2026-12-23T04:00:00Z',
  ...patch,
});
const active = { id: 1, orderId: 77, createdBy: 3, status: 'delivering', syncError: null };

describe('ShippingService.create', () => {
  it('thu hộ đúng tổng tiền đơn COD và lưu vận đơn', async () => {
    const { service, ghn, shipments } = setup();
    await service.create(77, box, 3);
    expect(ghn.create.mock.calls[0][0]).toMatchObject({
      codAmount: 285_000,
      clientOrderCode: 'KIDO-77-1',
    });
    expect(shipments.save.mock.calls[0][0]).toMatchObject({
      ghnOrderCode: 'LADFYR',
      fee: 20_900,
      createdBy: 3,
    });
  });

  it('đơn đã trả online thì không thu hộ', async () => {
    const { service, ghn } = setup({ paymentMethod: 'momo', paymentStatus: 'Paid' });
    await service.create(77, box, 3);
    expect(ghn.create.mock.calls[0][0].codAmount).toBe(0);
  });

  it.each([
    ['online chưa trả tiền', { paymentMethod: 'momo' as const }, []],
    ['chưa xác nhận', { status: 'Pending' }, []],
    ['thiếu phường', { ward: null }, []],
    ['đã có vận đơn', {}, [active]],
  ])('từ chối khi %s', async (_name, patch, existing) => {
    const { service, ghn } = setup(patch, existing);
    await expect(service.create(77, box, 3)).rejects.toThrow();
    expect(ghn.create).not.toHaveBeenCalled();
  });

  it('tạo lại sau khi huỷ dùng mã mới', async () => {
    const { service, ghn } = setup({}, [{ ...active, status: 'cancel' }]);
    await service.create(77, box, 3);
    expect(ghn.create.mock.calls[0][0].clientOrderCode).toBe('KIDO-77-2');
  });
});

describe('ShippingService.handleWebhook', () => {
  it('delivered: Confirmed → Shipping → Completed', async () => {
    const { service, updateStatus } = setup({}, [active]);
    await service.handleWebhook(event());
    expect(updateStatus.mock.calls).toEqual([
      [77, 'Shipping', 3],
      [77, 'Completed', 3],
    ]);
  });

  it.each(['ready_to_pick', 'picking', 'cancel'])('%s không đổi trạng thái đơn', async (Status) => {
    const { service, updateStatus } = setup({}, [active]);
    await service.handleWebhook(event({ Status }));
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('hàng hoàn không hoàn tất đơn', async () => {
    const { service, updateStatus } = setup({ status: 'Shipping' }, [active]);
    await service.handleWebhook(event({ Status: 'returned' }));
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('giao một phần thì báo admin, không tự hoàn tất', async () => {
    const { service, updateStatus, shipments } = setup({ status: 'Shipping' }, [active]);
    await service.handleWebhook(event({ PartialReturnCode: 'ABC' }));
    expect(updateStatus).not.toHaveBeenCalled();
    expect(shipments.update).toHaveBeenLastCalledWith(1, {
      syncError: expect.stringContaining('một phần'),
    });
  });

  it('bỏ qua sự kiện cũ, shop khác và vận đơn lạ', async () => {
    const late = setup({}, [{ ...active, lastEventAt: new Date('2026-12-24') }]);
    await late.service.handleWebhook(event());
    const other = setup({}, [active]);
    await other.service.handleWebhook(event({ ShopID: 1 }));
    const unknown = setup({}, []);
    await unknown.service.handleWebhook(event());
    for (const s of [late, other, unknown]) expect(s.shipments.update).not.toHaveBeenCalled();
  });

  it('lỗi nghiệp vụ ghi sync_error; lỗi tạm thời ném ra để GHN gửi lại', async () => {
    const business = setup({}, [active]);
    business.updateStatus.mockRejectedValue(new BadRequestException('Không đủ tồn'));
    await business.service.handleWebhook(event());
    expect(business.shipments.update).toHaveBeenLastCalledWith(1, { syncError: 'Không đủ tồn' });

    const temporary = setup({}, [active]);
    temporary.updateStatus.mockRejectedValue(new ServiceUnavailableException());
    await expect(temporary.service.handleWebhook(event())).rejects.toThrow();
  });
});

describe('ShippingQuoteService', () => {
  const size = { id: 1, weight: 500, length: 20, width: 10, height: 5 };
  function quotes(rows: unknown[]) {
    const preview = jest.fn(async (_input: GhnOrderInput) => ({
      order_code: '',
      total_fee: 30_000,
      expected_delivery_time: null,
    }));
    const service = new ShippingQuoteService(
      { query: jest.fn(async () => rows) } as unknown as DataSource,
      { enabled: true, preview } as unknown as GhnClient,
    );
    return { service, preview };
  }

  it('cộng cân nặng và xếp chồng chiều cao', async () => {
    const { service, preview } = quotes([size]);
    const result = await service.quote([{ variantId: 1, quantity: 3 }], to);
    expect(result).toMatchObject({ available: true, fee: 30_000 });
    expect(preview.mock.calls[0][0].parcel).toEqual({
      weightGram: 1500,
      lengthCm: 20,
      widthCm: 10,
      heightCm: 15,
    });
  });

  it('thiếu cân nặng hoặc quá cỡ thì không đoán phí', async () => {
    const missing = quotes([{ ...size, weight: null }]);
    expect(await missing.service.quote([{ variantId: 1, quantity: 1 }], to)).toEqual({
      available: false,
      reason: 'MISSING_SIZE',
    });
    const big = quotes([size]);
    expect(await big.service.quote([{ variantId: 1, quantity: 101 }], to)).toEqual({
      available: false,
      reason: 'OVERSIZE',
    });
    expect(big.preview).not.toHaveBeenCalled();
  });

  it('GHN lỗi thì trả UNAVAILABLE, không ném', async () => {
    const { service, preview } = quotes([size]);
    preview.mockRejectedValue(new ServiceUnavailableException());
    expect(await service.quote([{ variantId: 1, quantity: 1 }], to)).toEqual({
      available: false,
      reason: 'UNAVAILABLE',
    });
  });
});

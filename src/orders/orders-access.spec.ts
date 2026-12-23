import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { JwtStrategy } from '../auth/jwt.strategy';
import { RolesController } from '../role/roles.controller';
import { RolesService } from '../role/roles.service';
import { TcnVendingService } from '../tcn-vending/tcn-vending.service';
import { CheckoutService } from './checkout.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

const secret = 'test-secret';
const order = {
  id: 5,
  totalAmount: 100,
  paymentStatus: 'Paid',
  recipientName: 'Nguyễn Văn An',
  recipientPhone: '0912345678',
  street: '12 Lê Lợi',
  ward: 'Bến Nghé',
  district: 'Quận 1',
  city: 'TP.HCM',
  fullAddress: '12 Lê Lợi, Bến Nghé, Quận 1, TP.HCM',
  invoiceTaxCode: '0319127924',
  user: { email: 'an@example.com' },
  customer: { phone: '0912345678' },
  items: [
    {
      id: 9,
      quantity: 1,
      pricePerUnit: 100,
      variant: { name: 'Đỏ', product: { productName: 'Robot' } },
    },
  ],
};

describe('quyền truy cập API đơn hàng và vai trò', () => {
  let app: INestApplication<Server>;
  let base: string;
  const calls: string[] = [];
  // Mọi hàm service đều ghi lại lời gọi, để chắc chắn request bị chặn không chạm tới service.
  const service = (name: string, overrides: Record<string, unknown> = {}) =>
    new Proxy(overrides, {
      get: (target, key) => {
        if (
          typeof key === 'symbol' ||
          key === 'then' ||
          key.startsWith('on') ||
          key.startsWith('before')
        )
          return undefined;
        return (
          target[key] ??
          (() => {
            calls.push(`${name}.${key}`);
            return Promise.resolve({ data: [] });
          })
        );
      },
    });

  const token = (role: string, permissions: string[]) =>
    'Bearer ' + new JwtService({ secret }).sign({ sub: 1, role: { name: role }, permissions });
  const call = (method: string, path: string, authorization?: string) =>
    fetch(base + path, { method, headers: authorization ? { authorization } : {} });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [PassportModule],
      controllers: [OrdersController, RolesController],
      providers: [
        JwtStrategy,
        { provide: ConfigService, useValue: { get: () => secret } },
        {
          provide: OrdersService,
          useValue: service('orders', { findOne: () => Promise.resolve(order) }),
        },
        { provide: CheckoutService, useValue: service('checkout') },
        { provide: TcnVendingService, useValue: { byId: () => Promise.resolve(undefined) } },
        { provide: RolesService, useValue: service('roles') },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });
  afterAll(() => app.close());
  beforeEach(() => {
    calls.length = 0;
  });

  const orderRoutes: [string, string][] = [
    ['GET', '/orders'],
    ['GET', '/orders/overview'],
    ['GET', '/orders/shortages'],
    ['GET', '/orders/revenue'],
    ['GET', '/orders/price-chart'],
    ['GET', '/orders/profit-by-product'],
    ['GET', '/orders/status'],
    ['GET', '/orders/payment-method'],
    ['GET', '/orders/5'],
    ['DELETE', '/orders/5'],
  ];
  const roleRoutes: [string, string][] = [
    ['GET', '/roles'],
    ['GET', '/roles/permissions'],
    ['GET', '/roles/3'],
    ['POST', '/roles'],
    ['PATCH', '/roles/3'],
    ['DELETE', '/roles/3'],
    ['POST', '/roles/3/permissions'],
    ['DELETE', '/roles/3/permissions'],
  ];

  it.each([...orderRoutes, ...roleRoutes])(
    '%s %s: chưa đăng nhập 401, khách 403',
    async (method, path) => {
      expect((await call(method, path)).status).toBe(401);
      expect((await call(method, path, 'Bearer sai')).status).toBe(401);
      expect((await call(method, path, token('CUSTOMER', ['order.create']))).status).toBe(403);
      expect(calls).toEqual([]);
    },
  );

  it('nhân viên có quyền xem được đơn nhưng không xoá / không sửa vai trò nếu thiếu quyền', async () => {
    const support = token('SUPPORT', ['order.read']);
    expect((await call('GET', '/orders/overview', support)).status).toBe(200);
    const detail = (await (await call('GET', '/orders/5', support)).json()) as Record<
      string,
      unknown
    >;
    expect(detail.recipientPhone).toBe('0912345678');
    expect((await call('DELETE', '/orders/5', support)).status).toBe(403);
    expect((await call('GET', '/roles', support)).status).toBe(403);
  });

  it('admin xoá được đơn và xem được vai trò', async () => {
    const admin = token('ADMIN', ['order.read', 'order.delete']);
    expect((await call('DELETE', '/orders/5', admin)).status).toBe(200);
    expect((await call('GET', '/roles', admin)).status).toBe(200);
    expect(calls).toEqual(['orders.remove', 'roles.findAll']);
  });

  it('by-code vẫn công khai cho trang thanh toán nhưng không lộ thông tin cá nhân', async () => {
    const res = await call('GET', '/orders/by-code/5_1766396065561');
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text) as { orderId: number; items: { variant: unknown }[] };
    expect(body).toMatchObject({
      orderId: 5,
      totalAmount: 100,
      recipientName: '*** An',
      recipientPhone: '*** 678',
      fullAddress: 'Bến Nghé, Quận 1, TP.HCM',
    });
    expect(body.items[0].variant).toEqual({ variantName: 'Đỏ', product: { productName: 'Robot' } });
    for (const secretText of ['0912345678', 'Lê Lợi', 'an@example.com', '0319127924', 'Nguyễn'])
      expect(text).not.toContain(secretText);
  });
});

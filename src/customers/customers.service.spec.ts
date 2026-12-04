import { jest } from '@jest/globals';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import type { DataSource, EntityManager } from 'typeorm';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { OrderStatus } from 'src/orders/order-status.enum';
import { CustomerAddress } from 'src/customer-address/entities/customer-address.entity';
import { CustomersQueryDto } from './customers-query.dto';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { Customer, CustomerType } from './entities/customer.entity';

function customerRepo(initial: Partial<Customer>[] = []) {
  const rows = initial.map((row, i) =>
    Object.assign(new Customer(), { id: i + 1, userId: null, ...row }),
  );
  return {
    rows,
    findOneBy: jest.fn(
      async (where: Partial<Customer>) =>
        rows.find((row) =>
          Object.entries(where).every(([key, value]) =>
            typeof value === 'object' && value !== null
              ? row[key as keyof Customer] === null
              : row[key as keyof Customer] === value,
          ),
        ) ?? null,
    ),
    create: jest.fn((values: Partial<Customer>) => Object.assign(new Customer(), values)),
    merge: jest.fn((target: Customer, patch: Partial<Customer>) => Object.assign(target, patch)),
    save: jest.fn(async (row: Customer) => {
      if (!row.id) {
        row.id = rows.length + 1;
        rows.push(row);
      }
      return row;
    }),
  };
}

describe('CustomersService (admin queries)', () => {
  const query = jest.fn<DataSource['query']>();
  const service = new CustomersService({ query } as unknown as DataSource);

  beforeEach(() => query.mockReset());

  it('binds keyword, type and account filters and caps the page size at 100', async () => {
    query.mockResolvedValue([{ data: [], totalItems: '201' }]);

    await expect(
      service.list({
        keyword: "  O'Neil_100%  ",
        customerType: 'business' as CustomersQueryDto['customerType'],
        hasAccount: false,
        page: 4,
        limit: 500,
      }),
    ).resolves.toEqual({
      data: [],
      meta: { totalItems: 201, totalPages: 3, page: 4, limit: 100 },
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('FROM customers c'), [
      OrderStatus.Cancelled,
      "%O'Neil\\_100\\%%",
      'business',
      false,
      100,
      300,
    ]);
  });

  it('returns 404 when the customer does not exist', async () => {
    query.mockResolvedValue([]);
    await expect(service.findOne(31)).rejects.toBeInstanceOf(NotFoundException);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('WHERE c.id = $2'), [
      OrderStatus.Cancelled,
      31,
    ]);
  });

  it('formats order codes in recent history', async () => {
    query.mockResolvedValue([
      { detail: { customerId: 31, recentOrders: [{ id: 12, orderId: 12, status: 'Cancelled' }] } },
    ]);
    await expect(service.findOne(31)).resolves.toEqual({
      customerId: 31,
      recentOrders: [{ id: 12, orderId: 12, code: 'DH0012', status: 'Cancelled' }],
    });
  });
});

describe('CustomersService (domain)', () => {
  const setup = (initial: Partial<Customer>[] = [], addresses: Partial<CustomerAddress>[] = []) => {
    const customers = customerRepo(initial);
    const addressRepo = { find: jest.fn(async () => addresses) };
    const getRepository = (entity: unknown) => (entity === Customer ? customers : addressRepo);
    const manager = {
      getRepository,
      query: jest.fn(async () => []),
    } as unknown as EntityManager;
    const service = new CustomersService({ getRepository } as unknown as DataSource);
    return { customers, manager, service };
  };

  it('creates a guest profile once per phone and ignores placeholder emails', async () => {
    const { customers, manager, service } = setup();
    const first = await service.findOrCreateByPhone(manager, {
      phone: '0912345678',
      fullName: ' Nguyễn An ',
      email: 'guest_1@noemail.local',
    });
    expect(first).toMatchObject({
      fullName: 'Nguyễn An',
      email: null,
      userId: null,
      source: 'guest',
    });
    expect(manager.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtext($1))', [
      'customer-phone:0912345678',
    ]);

    const again = await service.findOrCreateByPhone(manager, {
      phone: '0912345678',
      fullName: 'Tên khác',
      email: 'an@example.com',
    });
    expect(again).toBe(first);
    expect(again).toMatchObject({ fullName: 'Nguyễn An', email: 'an@example.com' });
    expect(customers.rows).toHaveLength(1);
  });

  it('upgrades a profile to business when company details are sent', async () => {
    const { manager, service } = setup([{ phone: '0912345678', fullName: 'An' }]);
    await expect(
      service.findOrCreateByPhone(manager, {
        phone: '0912345678',
        customerType: CustomerType.BUSINESS,
        companyName: 'Kido',
        taxId: '0101',
      }),
    ).resolves.toMatchObject({ customerType: 'business', companyName: 'Kido', taxId: '0101' });
  });

  it('attaches a new account to the guest profile with the same phone', async () => {
    const { customers, manager, service } = setup([{ phone: '0912345678', fullName: 'An' }]);
    await expect(
      service.attachAccount(manager, { userId: 9, phone: '0912345678', fullName: 'An mới' }),
    ).resolves.toMatchObject({ id: 1, userId: 9, fullName: 'An' });
    expect(customers.rows).toHaveLength(1);
  });

  it('refuses to attach a phone that already belongs to another account', async () => {
    const { manager, service } = setup([{ phone: '0912345678', fullName: 'An', userId: 3 }]);
    await expect(
      service.attachAccount(manager, { userId: 9, phone: '0912345678', fullName: 'An' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('looks up a guest with masked name and masked addresses only', async () => {
    const { service } = setup(
      [{ phone: '0912345678', fullName: 'Nguyễn Văn An' }],
      [
        Object.assign(new CustomerAddress(), {
          id: 4,
          label: 'Nhà',
          fullName: 'Trần Thị Bình',
          street: '12 Nguyễn Huệ',
          ward: 'Bến Nghé',
          district: 'Quận 1',
          city: 'TP HCM',
          isDefault: true,
        }),
      ],
    );
    const result = await service.lookup('0912345678');
    expect(result).toEqual({
      exists: true,
      hasAccount: false,
      displayName: 'Ng***n A',
      addresses: [
        {
          id: 4,
          label: 'Nhà',
          recipientName: 'T***n B',
          area: 'Bến Nghé, Quận 1, TP HCM',
          isDefault: true,
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain('Nguyễn Huệ');
  });

  it('does not reveal addresses of a phone that has an account', async () => {
    const { service } = setup([{ phone: '0912345678', fullName: 'Nguyễn An', userId: 3 }]);
    await expect(service.lookup('0912345678')).resolves.toEqual({
      exists: true,
      hasAccount: true,
      displayName: 'Ng***n A',
    });
    await expect(service.lookup('0987654321')).resolves.toEqual({ exists: false });
  });
});

describe('CustomersController', () => {
  it('validates pagination and filters', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true });
    const metadata = { type: 'query', metatype: CustomersQueryDto } as const;

    await expect(
      pipe.transform({ keyword: '', customerType: '', hasAccount: 'false' }, metadata),
    ).resolves.toMatchObject({ page: 1, limit: 20, customerType: undefined, hasAccount: false });
    await expect(pipe.transform({ page: '0' }, metadata)).rejects.toMatchObject({ status: 400 });
    await expect(pipe.transform({ customerType: 'staff' }, metadata)).rejects.toMatchObject({
      status: 400,
    });
  });

  it.each(['list', 'findOne'] as const)('requires JWT and user.read for %s', (method) => {
    expect(Reflect.getMetadata(GUARDS_METADATA, CustomersController)).toEqual([
      JwtAuthGuard,
      PermissionGuard,
    ]);

    const guard = new PermissionGuard(new Reflector());
    const context = (permissions: string[]) =>
      ({
        getClass: () => CustomersController,
        getHandler: () => CustomersController.prototype[method],
        switchToHttp: () => ({ getRequest: () => ({ user: { permissions } }) }),
      }) as unknown as ExecutionContext;

    expect(() => guard.canActivate(context([]))).toThrow(ForbiddenException);
    expect(guard.canActivate(context(['user.read']))).toBe(true);
  });
});

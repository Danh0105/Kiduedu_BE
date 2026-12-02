import { jest } from '@jest/globals';
import { ForbiddenException, NotFoundException, ValidationPipe } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import type { DataSource } from 'typeorm';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { OrderStatus } from 'src/orders/order-status.enum';
import { CustomersQueryDto } from './customers-query.dto';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

describe('CustomersService', () => {
  const query = jest.fn<DataSource['query']>();
  const service = new CustomersService({ query } as unknown as DataSource);

  beforeEach(() => query.mockReset());

  it('binds the keyword and customer type and caps the page size at 100', async () => {
    query.mockResolvedValue([{ data: [], totalItems: '201' }]);

    await expect(
      service.list({
        keyword: "  O'Neil_100%  ",
        customerType: 'business' as CustomersQueryDto['customerType'],
        page: 4,
        limit: 500,
      }),
    ).resolves.toEqual({
      data: [],
      meta: { totalItems: 201, totalPages: 3, page: 4, limit: 100 },
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('ILIKE $2'), [
      OrderStatus.Cancelled,
      "%O'Neil\\_100\\%%",
      'business',
      100,
      300,
    ]);
  });

  it('returns 404 when the customer-scoped query finds no row', async () => {
    query.mockResolvedValue([]);

    await expect(service.findOne(31)).rejects.toBeInstanceOf(NotFoundException);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("r.name = 'CUSTOMER'"), [
      OrderStatus.Cancelled,
      31,
    ]);
  });

  it('formats order codes and keeps cancelled orders in recent history', async () => {
    query.mockResolvedValue([
      { detail: { userId: 31, recentOrders: [{ orderId: 12, status: 'Cancelled' }] } },
    ]);

    await expect(service.findOne(31)).resolves.toEqual({
      userId: 31,
      recentOrders: [{ orderId: 12, code: 'DH0012', status: 'Cancelled' }],
    });
  });
});

describe('CustomersController', () => {
  it('validates pagination and accepts empty optional query filters', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true });
    const metadata = { type: 'query', metatype: CustomersQueryDto } as const;

    await expect(
      pipe.transform({ keyword: '', customerType: '' }, metadata),
    ).resolves.toMatchObject({
      page: 1,
      limit: 20,
      customerType: undefined,
    });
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

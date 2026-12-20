import { ForbiddenException } from '@nestjs/common';
import { jest } from '@jest/globals';
import type { Repository } from 'typeorm';
import type { AuthUser } from 'src/common/auth/ownership';
import { SupplierService } from './supplier.service';
import { requireAny } from './supplier.controller';
import type { Supplier } from './supplier.entity';

type SupplierRow = Partial<Supplier> & { supplierId: string };

const store = (id: number): AuthUser => ({
  user_id: id,
  role: { name: 'STORE' },
  permissions: ['supplier.read'],
});
const A = '0190a000-0000-7000-8000-000000000001';
const B = '0190a000-0000-7000-8000-000000000002';
const admin: AuthUser = { user_id: 1, role: { name: 'ADMIN' }, permissions: ['inventory.read'] };

interface QueryBuilderStub {
  where: () => QueryBuilderStub;
  andWhere: () => QueryBuilderStub;
  getExists: () => Promise<boolean>;
}

function make(rows: Record<string, SupplierRow>, receipts = 0) {
  const repo = {
    findOne: jest.fn(({ where }: { where: { supplierId: string } }) =>
      Promise.resolve(rows[where.supplierId] ?? null),
    ),
    create: jest.fn((x: Partial<Supplier>) => x),
    save: jest.fn((x: Partial<Supplier>) => Promise.resolve(x)),
    remove: jest.fn(() => Promise.resolve(undefined)),
    query: jest.fn(() => Promise.resolve([{ n: receipts }])),
    createQueryBuilder: jest.fn(() => {
      const qb: QueryBuilderStub = {
        where: () => qb,
        andWhere: () => qb,
        getExists: () => Promise.resolve(false),
      };
      return qb;
    }),
  };
  return { svc: new SupplierService(repo as unknown as Repository<Supplier>), repo };
}

describe('suppliers per store', () => {
  it('requireAny accepts any listed permission', () => {
    expect(() => requireAny(admin, ['supplier.read', 'inventory.read'])).not.toThrow();
    expect(() => requireAny({ permissions: [] }, ['supplier.read'])).toThrow(ForbiddenException);
  });

  it('store sees only its own suppliers', async () => {
    const { svc } = make({
      [A]: { supplierId: A, createdBy: 22 },
      [B]: { supplierId: B, createdBy: null },
    });
    await expect(svc.findOne(A, store(22))).resolves.toMatchObject({ supplierId: A });
    await expect(svc.findOne(B, store(22))).rejects.toThrow('Không tìm thấy');
    await expect(svc.findOne(A, store(23))).rejects.toThrow('Không tìm thấy');
    await expect(svc.findOne(B, admin)).resolves.toMatchObject({ supplierId: B });
  });

  it('new supplier is owned by the store and trimmed', async () => {
    const { svc, repo } = make({});
    const s = await svc.create({ supplierName: '  NCC A ', email: 'A@X.VN' }, store(22));
    expect(s).toMatchObject({
      supplierName: 'NCC A',
      email: 'a@x.vn',
      createdBy: 22,
      updatedBy: 22,
    });
    expect(repo.save).toHaveBeenCalled();
  });

  it('refuses deleting a supplier used by receipts', async () => {
    const { svc, repo } = make({ [A]: { supplierId: A, createdBy: 22 } }, 2);
    await expect(svc.remove(A, store(22))).rejects.toThrow('phiếu nhập');
    expect(repo.remove).not.toHaveBeenCalled();
  });
});

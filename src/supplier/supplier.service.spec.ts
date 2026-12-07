import { ForbiddenException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { SupplierService } from './supplier.service';
import { requireAny } from './supplier.controller';

const store = (id: number) => ({
  user_id: id,
  role: { name: 'STORE' },
  permissions: ['supplier.read'],
});
const A = '0190a000-0000-7000-8000-000000000001';
const B = '0190a000-0000-7000-8000-000000000002';
const admin = { user_id: 1, role: { name: 'ADMIN' }, permissions: ['inventory.read'] };

function make(rows: Record<string, any>, receipts = 0) {
  const repo: any = {
    findOne: jest.fn(async ({ where }: any) => rows[where.supplierId] ?? null),
    create: jest.fn((x: any) => x),
    save: jest.fn(async (x: any) => x),
    remove: jest.fn(async () => undefined),
    query: jest.fn(async () => [{ n: receipts }]),
    createQueryBuilder: jest.fn(() => {
      const qb: any = {};
      for (const m of ['where', 'andWhere']) qb[m] = jest.fn(() => qb);
      qb.getExists = jest.fn(async () => false);
      return qb;
    }),
  };
  return { svc: new SupplierService(repo), repo };
}

describe('suppliers per store', () => {
  it('requireAny accepts any listed permission', () => {
    expect(() => requireAny(admin as any, ['supplier.read', 'inventory.read'])).not.toThrow();
    expect(() => requireAny({ permissions: [] } as any, ['supplier.read'])).toThrow(
      ForbiddenException,
    );
  });

  it('store sees only its own suppliers', async () => {
    const { svc } = make({
      [A]: { supplierId: A, createdBy: 22 },
      [B]: { supplierId: B, createdBy: null },
    });
    await expect(svc.findOne(A, store(22) as any)).resolves.toMatchObject({ supplierId: A });
    await expect(svc.findOne(B, store(22) as any)).rejects.toThrow('Không tìm thấy');
    await expect(svc.findOne(A, store(23) as any)).rejects.toThrow('Không tìm thấy');
    await expect(svc.findOne(B, admin as any)).resolves.toMatchObject({ supplierId: B });
  });

  it('new supplier is owned by the store and trimmed', async () => {
    const { svc, repo } = make({});
    const s: any = await svc.create(
      { supplierName: '  NCC A ', email: 'A@X.VN' } as any,
      store(22) as any,
    );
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
    await expect(svc.remove(A, store(22) as any)).rejects.toThrow('phiếu nhập');
    expect(repo.remove).not.toHaveBeenCalled();
  });
});

import { jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import 'reflect-metadata';
import { ROLES_KEY } from 'src/auth/roles.decorator';
import { ManufacturingController } from './manufacturing.controller';
import { ManufacturingService, actorUserId } from './manufacturing.service';

const row = (id: number, isMaterial: boolean) => ({
  variant_id: id,
  variant_name: 'Mặc định',
  barcode: null,
  product_id: id * 10,
  product_name: 'SP ' + id,
  unit_code: 'kg',
  unit_name: 'Kilogram',
  allows_fraction: true,
  is_material: isMaterial,
});

function setup(rows: any[]) {
  const db = { query: jest.fn(async () => rows) };
  const client = {
    post: jest.fn(async (_p: string, body: any) => ({
      id: 'b1',
      status: 'DRAFT',
      createdBy: '7@kidoedu-be',
      ...body,
      lines: [],
    })),
    get: jest.fn(),
  };
  const links = { ensureVariant: jest.fn(async (v: number) => 'item-' + v) };
  return {
    svc: new ManufacturingService(db as any, client as any, links as any),
    db,
    client,
    links,
  };
}

describe('actorUserId', () => {
  it('lấy user id từ "id@app"', () => {
    expect(actorUserId('12@kidoedu-be')).toBe(12);
    expect(actorUserId('kidoedu-be')).toBeNull();
    expect(actorUserId(null)).toBeNull();
  });
});

describe('ManufacturingService.create', () => {
  const dto = {
    name: 'Bánh',
    outputVariantId: 1,
    outputQuantity: '10',
    lines: [{ variantId: 2, quantity: '1.5' }],
  };

  it('từ chối vật tư không thuộc danh mục Vật tư', async () => {
    const { svc, client } = setup([row(1, false), row(2, false)]);
    await expect(svc.create(dto, 7)).rejects.toThrow(BadRequestException);
    expect(client.post).not.toHaveBeenCalled();
  });

  it('từ chối vật tư lặp', async () => {
    const { svc } = setup([row(1, false), row(2, true)]);
    await expect(svc.create({ ...dto, lines: [dto.lines[0], dto.lines[0]] }, 7)).rejects.toThrow(
      /lặp/,
    );
  });

  it('đổi phân loại → mặt hàng kho, mã mặc định CT-<thành phẩm>, gửi kèm người tạo', async () => {
    const { svc, client } = setup([row(1, false), row(2, true)]);
    await svc.create(dto, 7);
    expect(client.post).toHaveBeenCalledWith(
      '/v1/boms',
      {
        code: 'CT-1',
        name: 'Bánh',
        outputItemId: 'item-1',
        outputQuantity: '10',
        lines: [{ itemId: 'item-2', quantity: '1.5' }],
      },
      7,
    );
  });
});

describe('ManufacturingService.approve', () => {
  it('chỉ duyệt công thức đang chờ duyệt', async () => {
    const { svc, client } = setup([]);
    client.get.mockResolvedValue({ id: 'b1', status: 'DRAFT' } as never);
    await expect(svc.approve('b1', {}, 1)).rejects.toThrow(/chờ duyệt/);
    expect(client.post).not.toHaveBeenCalled();
  });
});

describe('lệnh sản xuất', () => {
  it('xuất vật tư: đổi phân loại → mặt hàng kho theo inventory_platform_links', async () => {
    const { svc, db, client } = setup([]);
    db.query
      .mockResolvedValueOnce([{ local_id: '2', platform_id: 'item-2' }] as never)
      .mockResolvedValue([] as never);
    client.post.mockResolvedValueOnce({
      id: 'op1',
      status: 'POSTED',
      lines: [{ itemId: 'item-2', quantity: '3' }],
    } as never);
    await svc.issueMaterials('o1', { lines: [{ variantId: 2, quantity: '3' }] }, 9);
    expect(client.post).toHaveBeenCalledWith(
      '/v1/production-orders/o1/material-issues',
      { lines: [{ itemId: 'item-2', quantity: '3' }] },
      9,
    );
  });

  it('xuất vật tư: phân loại chưa có mặt hàng kho → 400, không gọi service', async () => {
    const { svc, client } = setup([]);
    await expect(
      svc.issueMaterials('o1', { lines: [{ variantId: 5, quantity: '1' }] }, 9),
    ).rejects.toThrow(BadRequestException);
    expect(client.post).not.toHaveBeenCalled();
  });

  it('ghi thành phẩm: gửi lô khi có số lô', async () => {
    const { svc, client } = setup([]);
    client.post.mockResolvedValueOnce({ id: 'op2', status: 'POSTED', lines: [] } as never);
    await svc.recordOutput(
      'o1',
      { goodQuantity: '10', batchNumber: 'LO-1', manufacturedOn: '2026-12-18' },
      9,
    );
    expect(client.post).toHaveBeenCalledWith(
      '/v1/production-orders/o1/outputs',
      {
        goodQuantity: '10',
        scrapQuantity: '0',
        batch: { batchNumber: 'LO-1', manufacturedOn: '2026-12-18' },
      },
      9,
    );
  });
});

describe('phân quyền ManufacturingController', () => {
  const roles = (name?: keyof ManufacturingController) =>
    Reflect.getMetadata(
      ROLES_KEY,
      name ? ManufacturingController.prototype[name] : ManufacturingController,
    );
  it('xem: cả RD, RD_STAFF, ADMIN', () => {
    expect(roles()).toEqual(['RD', 'RD_STAFF', 'ADMIN']);
  });
  it('công thức và tạo / phát hành lệnh: RD, ADMIN; duyệt: chỉ ADMIN', () => {
    for (const m of [
      'create',
      'update',
      'submit',
      'revise',
      'createOrder',
      'release',
      'cancel',
    ] as const)
      expect(roles(m)).toEqual(['RD', 'ADMIN']);
    expect(roles('approve')).toEqual(['ADMIN']);
    expect(roles('reject')).toEqual(['ADMIN']);
  });
  it('thực hiện lệnh: dùng quyền mặc định (gồm RD_STAFF)', () => {
    for (const m of ['issue', 'output', 'complete'] as const) expect(roles(m)).toBeUndefined();
  });
});

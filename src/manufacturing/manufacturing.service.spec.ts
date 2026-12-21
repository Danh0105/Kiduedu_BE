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
  const remoteOrder = (over: any = {}) => ({
    id: 'o1',
    outputItemId: 'item-1',
    materialWarehouseId: 'w1',
    outputWarehouseId: 'w2',
    bomId: 'b1',
    status: 'RELEASED',
    operations: [],
    ...over,
  });
  const bom = { id: 'b1', code: 'CT-1', revision: 1, name: 'Bánh', outputQuantity: '10' };

  it('bắt đầu: đủ vật tư → một lần xuất toàn bộ (body rỗng)', async () => {
    const { svc, client } = setup([]);
    client.get.mockImplementation((async (p: string) =>
      p.endsWith('/availability')
        ? { orderId: 'o1', sufficient: true, data: [] }
        : p.startsWith('/v1/boms')
          ? bom
          : remoteOrder()) as never);
    await svc.start('o1', 9);
    expect(client.post).toHaveBeenCalledTimes(1);
    expect(client.post).toHaveBeenCalledWith('/v1/production-orders/o1/material-issues', {}, 9);
  });

  it('bắt đầu: thiếu vật tư → 409 kèm dòng thiếu, không gọi kho', async () => {
    const { svc, client } = setup([]);
    const short = {
      itemId: 'item-2',
      required: '5',
      issued: '0',
      pending: '0',
      remaining: '5',
      available: '2',
      shortage: '3',
    };
    const ok = { ...short, itemId: 'item-3', available: '9', shortage: '0' };
    client.get.mockImplementation((async (p: string) =>
      p.endsWith('/availability')
        ? { orderId: 'o1', sufficient: false, data: [short, ok] }
        : remoteOrder()) as never);
    const err: any = await svc.start('o1', 9).catch((e) => e);
    expect(err.getStatus()).toBe(409);
    expect(err.getResponse().details.map((m: any) => m.itemId)).toEqual(['item-2']);
    expect(client.post).not.toHaveBeenCalled();
  });

  it('bắt đầu: đã xuất rồi → không xuất lần hai', async () => {
    const { svc, client } = setup([]);
    client.get.mockImplementation((async (p: string) =>
      p.startsWith('/v1/boms')
        ? bom
        : remoteOrder({
            operations: [{ kind: 'MATERIAL_ISSUE', status: 'PENDING', lines: [] }],
          })) as never);
    await svc.start('o1', 9);
    expect(client.post).not.toHaveBeenCalled();
  });

  it('bắt đầu: lệnh nháp → 409', async () => {
    const { svc, client } = setup([]);
    client.get.mockResolvedValue(remoteOrder({ status: 'DRAFT' }) as never);
    await expect(svc.start('o1', 9)).rejects.toThrow(/đã phát hành/);
    expect(client.post).not.toHaveBeenCalled();
  });

  it('hoàn thành: nhập thành phẩm thực tế (cho phép khác kế hoạch) theo lô rồi đóng lệnh', async () => {
    const { svc, client } = setup([]);
    client.get.mockImplementation((async (p: string) =>
      p.startsWith('/v1/boms') ? bom : remoteOrder({ status: 'IN_PROGRESS' })) as never);
    await svc.finish(
      'o1',
      { goodQuantity: '12', batchNumber: 'LO-1', manufacturedOn: '2026-12-18' },
      9,
    );
    expect(client.post).toHaveBeenNthCalledWith(
      1,
      '/v1/production-orders/o1/outputs',
      {
        goodQuantity: '12',
        scrapQuantity: '0',
        batch: { batchNumber: 'LO-1', manufacturedOn: '2026-12-18' },
        allowOver: true,
      },
      9,
    );
    expect(client.post).toHaveBeenNthCalledWith(2, '/v1/production-orders/o1/complete', {}, 9);
  });

  it('hoàn thành: đã nhập thành phẩm (lần trước đóng lệnh lỗi) → chỉ đóng lệnh', async () => {
    const { svc, client } = setup([]);
    client.get.mockImplementation((async (p: string) =>
      p.startsWith('/v1/boms')
        ? bom
        : remoteOrder({
            status: 'IN_PROGRESS',
            operations: [
              { kind: 'PRODUCTION_OUTPUT', status: 'POSTED', goodQuantity: '12', lines: [] },
            ],
          })) as never);
    await svc.finish('o1', { goodQuantity: '12', batchNumber: 'LO-1' }, 9);
    expect(client.post).toHaveBeenCalledTimes(1);
    expect(client.post).toHaveBeenCalledWith('/v1/production-orders/o1/complete', {}, 9);
  });

  it('hoàn thành: lệnh chưa bắt đầu → 409, không nhập kho', async () => {
    const { svc, client } = setup([]);
    client.get.mockResolvedValue(remoteOrder() as never);
    await expect(svc.finish('o1', { goodQuantity: '1', batchNumber: 'LO-1' }, 9)).rejects.toThrow(
      /chưa bắt đầu/,
    );
    expect(client.post).not.toHaveBeenCalled();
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
  it('công thức, đề xuất vật tư: RD, ADMIN; lệnh, yêu cầu, duyệt: chỉ ADMIN', () => {
    for (const m of [
      'create',
      'update',
      'submit',
      'revise',
      'createProposal',
      'listRequests',
      'requestSummary',
    ] as const)
      expect(roles(m)).toEqual(['RD', 'ADMIN']);
    for (const m of [
      'createOrder',
      'release',
      'cancel',
      'approve',
      'reject',
      'createRequest',
      'cancelRequest',
      'requestCreateOrder',
      'approveProposal',
      'rejectProposal',
    ] as const)
      expect(roles(m)).toEqual(['ADMIN']);
  });
  it('thực hiện lệnh: dùng quyền mặc định (gồm RD_STAFF)', () => {
    for (const m of ['start', 'finish'] as const) expect(roles(m)).toBeUndefined();
  });
});

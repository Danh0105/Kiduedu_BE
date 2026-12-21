import { jest } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { ManufacturingController } from './manufacturing.controller';
import 'reflect-metadata';
import {
  ManufacturingRequestsService,
  REQUEST_EVENTS,
  trimDecimal,
} from './manufacturing-requests.service';
import { ManufacturingService } from './manufacturing.service';
import { MaterialProposalsService } from './material-proposals.service';

const reqRow = (over: Record<string, unknown> = {}) => ({
  id: 5,
  status: 'WAITING_BOM',
  output_variant_id: 1,
  planned_quantity: '10.500000',
  material_warehouse_id: 2,
  output_warehouse_id: 3,
  note: null,
  bom_id: null,
  order_id: null,
  created_by: 9,
  cancel_reason: null,
  created_at: new Date(0),
  updated_at: new Date(0),
  product_id: 10,
  product_name: 'Bánh',
  variant_name: 'Mặc định',
  material_warehouse_name: 'Kho VT',
  output_warehouse_name: 'Kho TP',
  created_by_name: 'admin',
  ...over,
});

describe('ManufacturingController: RD_STAFF không thấy lệnh DRAFT', () => {
  const orders = [
    { id: 'o1', status: 'DRAFT' },
    { id: 'o2', status: 'RELEASED' },
  ];
  const mfg = {
    orders: jest.fn(async () => ({ data: orders, page: null })),
    order: jest.fn(async (id: string) => orders.find((o) => o.id === id)),
  };
  const ctl = new ManufacturingController(mfg as any, {} as any, {} as any, {} as any);
  const staff = { user: { user_id: 8, role: { name: 'RD_STAFF' } } };
  const admin = { user: { user_id: 1, role: { name: 'ADMIN' } } };
  it('danh sách lọc DRAFT với RD_STAFF; ADMIN thấy đủ', async () => {
    expect((await ctl.orders({ limit: 20 } as any, staff)).data.map((o: any) => o.id)).toEqual([
      'o2',
    ]);
    expect((await ctl.orders({ status: 'DRAFT', limit: 20 } as any, staff)).data).toEqual([]);
    expect((await ctl.orders({ limit: 20 } as any, admin)).data).toHaveLength(2);
  });
  it('chi tiết lệnh DRAFT → 404 với RD_STAFF', async () => {
    await expect(ctl.order('o1', staff)).rejects.toThrow(NotFoundException);
    await expect(ctl.order('o2', staff)).resolves.toMatchObject({ id: 'o2' });
  });
});

describe('trimDecimal', () => {
  it('bỏ số 0 thừa của numeric', () => {
    expect(trimDecimal('10.500000')).toBe('10.5');
    expect(trimDecimal('10.000000')).toBe('10');
    expect(trimDecimal('100')).toBe('100');
  });
});

describe('ManufacturingService.approve', () => {
  it('chuyển lines → lineAdjustments cho manufacturing-services', async () => {
    const client = {
      get: jest.fn(async () => ({ id: 'b1', status: 'PENDING_APPROVAL', lines: [] })),
      post: jest.fn(async () => ({ id: 'b1', status: 'ACTIVE', lines: [] })),
    };
    const svc = new ManufacturingService(
      { query: jest.fn(async () => []) } as any,
      client as any,
      {} as any,
    );
    await svc.approve('b1', { note: 'OK', lines: [{ lineNo: 1, scrapPercent: '2.5' }] }, 7);
    expect(client.post).toHaveBeenCalledWith(
      '/v1/boms/b1/activate',
      { note: 'OK', lineAdjustments: [{ lineNo: 1, scrapPercent: '2.5' }] },
      7,
    );
    client.post.mockClear();
    await svc.approve('b1', {}, 7);
    expect(client.post).toHaveBeenCalledWith('/v1/boms/b1/activate', {}, 7);
  });
});

describe('MaterialProposalsService.assertApproved', () => {
  it('vật tư đề xuất chưa duyệt → 409 MATERIAL_NOT_APPROVED kèm danh sách', async () => {
    const db = {
      query: jest.fn(async () => [{ product_detail_id: 4, name: 'Keo', status: 'PENDING' }]),
    };
    const svc = new MaterialProposalsService(db as any);
    const err = await svc.assertApproved([4, 5]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({
      code: 'MATERIAL_NOT_APPROVED',
      details: [{ variantId: 4, name: 'Keo', status: 'PENDING' }],
    });
  });
  it('không có vật tư đề xuất chưa duyệt → qua; danh sách rỗng không truy vấn', async () => {
    const db = { query: jest.fn(async () => []) };
    const svc = new MaterialProposalsService(db as any);
    await expect(svc.assertApproved([4])).resolves.toBeUndefined();
    await svc.assertApproved([]);
    expect(db.query).toHaveBeenCalledTimes(1);
  });
});

describe('ManufacturingRequestsService', () => {
  function setup(opts: { waiting?: number[]; failFor?: number[]; status?: string } = {}) {
    const state = new Map<number, string>(
      (opts.waiting ?? [5]).map((id) => [id, opts.status ?? 'WAITING_BOM']),
    );
    const queries: string[] = [];
    const db: any = {
      query: jest.fn(async (sql: string, params: any[] = []) => {
        queries.push(sql);
        if (sql.startsWith('INSERT INTO manufacturing_requests')) return [{ id: 5 }];
        if (sql.includes('SELECT warehouse_id FROM warehouses'))
          return [{ warehouse_id: 2 }, { warehouse_id: 3 }];
        if (sql.includes('FROM users u JOIN roles')) return [{ user_id: 26 }, { user_id: 30 }];
        if (sql.includes("status = 'WAITING_BOM' AND output_variant_id"))
          return [...state.keys()].map((id) => ({ id }));
        if (sql.includes('FOR UPDATE'))
          return [reqRow({ id: params[0], status: state.get(params[0]) })];
        if (sql.startsWith("UPDATE manufacturing_requests SET status = 'ORDERED'")) {
          state.set(params[0], 'ORDERED');
          return [];
        }
        if (sql.includes('WHERE r.id = $1'))
          return [reqRow({ id: params[0], status: state.get(params[0]) ?? 'WAITING_BOM' })];
        return [];
      }),
    };
    db.transaction = jest.fn(async (fn: any) => fn(db));
    const manufacturing = {
      approve: jest.fn(async () => ({ id: 'bom-1', status: 'ACTIVE', output: { variantId: 1 } })),
      createOrder: jest.fn(async (dto: any, _actor: number, code: string) => {
        if ((opts.failFor ?? []).some((id) => code === 'YC-' + id)) throw new Error('kho lỗi');
        return { id: 'order-' + code, ...dto };
      }),
      variants: jest.fn(async () => new Map()),
    };
    const realtime = { publish: jest.fn(async () => undefined) };
    const svc = new ManufacturingRequestsService(db, manufacturing as any, realtime as any);
    return { svc, db, manufacturing, realtime, state, queries };
  }

  it('tạo yêu cầu → thông báo realtime tới từng tài khoản RD', async () => {
    const { svc, realtime } = setup();
    const r = await svc.create(
      { variantId: 1, plannedQuantity: '10.5', materialWarehouseId: 2, outputWarehouseId: 3 },
      9,
    );
    expect(r).toMatchObject({ id: 5, status: 'WAITING_BOM', plannedQuantity: '10.5' });
    expect(realtime.publish).toHaveBeenCalledWith(REQUEST_EVENTS.created, ['user:26', 'user:30'], {
      requestId: 5,
      variantId: 1,
      productName: 'Bánh',
    });
  });

  it('duyệt công thức → tạo lệnh (mã YC-<id>) cho mọi yêu cầu chờ; một yêu cầu lỗi không làm hỏng việc duyệt', async () => {
    const { svc, manufacturing, state } = setup({ waiting: [5, 6], failFor: [6] });
    const res = await svc.approveBom('bom-1', { lines: [{ lineNo: 1, scrapPercent: '3' }] }, 1);
    expect(manufacturing.approve).toHaveBeenCalledWith(
      'bom-1',
      { lines: [{ lineNo: 1, scrapPercent: '3' }] },
      1,
    );
    expect(res.status).toBe('ACTIVE');
    expect(res.orders).toEqual([{ requestId: 5, orderId: 'order-YC-5' }]);
    expect(res.failedRequests).toEqual([{ requestId: 6, message: 'kho lỗi' }]);
    expect(manufacturing.createOrder).toHaveBeenCalledWith(
      { bomId: 'bom-1', plannedQuantity: '10.5', materialWarehouseId: 2, outputWarehouseId: 3 },
      1,
      'YC-5',
    );
    expect(state.get(5)).toBe('ORDERED');
    expect(state.get(6)).toBe('WAITING_BOM');
  });

  it('tạo lệnh lại: yêu cầu đã ORDERED → 409, không gọi service', async () => {
    const { svc, manufacturing } = setup({ status: 'ORDERED' });
    await expect(svc.createOrder(5, { bomId: 'bom-1' }, 1)).rejects.toThrow(ConflictException);
    expect(manufacturing.createOrder).not.toHaveBeenCalled();
  });

  it('tạo lệnh lại: chưa có công thức → 409', async () => {
    const { svc } = setup();
    await expect(svc.createOrder(5, {}, 1)).rejects.toThrow(/chưa có công thức/);
  });

  it('lập công thức cho yêu cầu: thành phẩm phải trùng', async () => {
    const { svc } = setup();
    await expect(svc.assertForBom(5, 2)).rejects.toThrow(/trùng/);
    await expect(svc.assertForBom(5, 1)).resolves.toBeUndefined();
  });
});

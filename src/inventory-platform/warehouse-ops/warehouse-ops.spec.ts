import { jest } from '@jest/globals';
import { WarehouseOpsService } from './warehouse-ops.service';
import type { InventoryPlatformConfig } from '../inventory-platform.config';
import type { InventoryPlatformClient } from '../platform-client';
import type { InventoryPlatformLinksService } from '../inventory-platform-links.service';
import type { InventoryPlatformReadModelService } from '../inventory-platform-read-model.service';
import type { DocumentNumberService } from '../../common/document-number/document-number.service';
import type { DataSource } from 'typeorm';
import {
  dayBoundary,
  decimal,
  maskStocktakeLine,
  productDetailIdOf,
  receiptItemIdOfBatch,
  signedQuantity,
  typeLabel,
} from './warehouse-ops.labels';
import { mergeIssueLines } from '../inventory-platform.service';

const W1 = '11111111-1111-4111-8111-111111111111';
const DOC = '22222222-2222-4222-8222-222222222222';
const ST = '33333333-3333-4333-8333-333333333333';

/** Test doubles only implement what the test touches. */
const fake = <T>(value: unknown): T => value as T;

const service = (
  cfg: { enabled: boolean },
  deps: Partial<Record<'client' | 'links' | 'readModel' | 'ds', unknown>> = {},
) =>
  new WarehouseOpsService(
    fake<InventoryPlatformConfig>(cfg),
    fake<InventoryPlatformClient>(deps.client ?? {}),
    fake<InventoryPlatformLinksService>(deps.links ?? {}),
    fake<InventoryPlatformReadModelService>(deps.readModel ?? {}),
    fake<DataSource>(deps.ds ?? {}),
    fake<DocumentNumberService>({}),
  );

describe('warehouse-ops labels', () => {
  it('maps ids and labels', () => {
    expect(productDetailIdOf('KD-V-176')).toBe(176);
    expect(productDetailIdOf('variant:9')).toBe(9);
    expect(productDetailIdOf('X-1')).toBeNull();
    expect(receiptItemIdOfBatch('RI-42')).toBe(42);
    expect(receiptItemIdOfBatch('LOT-1')).toBeNull();
    expect(typeLabel('STOCKTAKE_ADJUSTMENT')).toBe('Điều chỉnh kiểm kê');
    expect(typeLabel('UNKNOWN')).toBe('UNKNOWN');
  });
  it('signs movements and formats decimals', () => {
    expect(signedQuantity('OUT', '3')).toBe(-3);
    expect(signedQuantity('TRANSFER_OUT', '2')).toBe(-2);
    expect(signedQuantity('ADJUST_IN', '5')).toBe(5);
    expect(decimal(1.5)).toBe('1.5');
    expect(() => decimal(-1)).toThrow();
  });
  it('converts day filters to VN boundaries', () => {
    expect(dayBoundary('2026-12-01', 'start')).toBe('2026-12-01T00:00:00.000+07:00');
    expect(dayBoundary('2026-12-01', 'end')).toBe('2026-12-01T23:59:59.999+07:00');
    expect(dayBoundary('', 'start')).toBeUndefined();
  });
  it('masks book quantities for blind counts', () => {
    const l = { expectedQuantity: 5, countedQuantity: 4, difference: -1 };
    expect(maskStocktakeLine(l, true)).toEqual({
      expectedQuantity: null,
      countedQuantity: 4,
      difference: null,
    });
    expect(maskStocktakeLine(l, false)).toBe(l);
  });
  it('merges issue lines per variant + batch', () => {
    expect(
      mergeIssueLines([
        { variantId: 2, quantity: 1 },
        { variantId: 1, quantity: 2, batchId: 'B' },
        { variantId: 2, quantity: 3 },
        { variantId: 1, quantity: 1, batchId: 'b' },
      ]),
    ).toEqual([
      { variantId: 1, quantity: 3, batchId: 'b' },
      { variantId: 2, quantity: 4, batchId: null },
    ]);
  });
});

describe('WarehouseOpsService', () => {
  const make = (client: unknown) => {
    const ds = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes("kind = 'warehouse'"))
          return [{ local_id: '1', platform_id: W1, warehouse_name: 'Kho HCM' }];
        if (sql.includes('FROM product_details'))
          return [{ product_detail_id: 176, detail_name: 'Đen', product_name: 'iPhone' }];
        return [];
      }),
    };
    const links = {
      ensureWarehouse: jest.fn(async () => W1),
      ensureVariant: jest.fn(async () => 'item-1'),
    };
    const readModel = { refresh: jest.fn(async () => undefined) };
    const svc = service({ enabled: true }, { client, links, readModel, ds });
    return { svc, readModel, links };
  };

  it('lists documents with local warehouse names and filters by warehouse', async () => {
    const client = {
      get: jest.fn(async () => ({
        data: [
          {
            id: DOC,
            documentNo: 'RC-1',
            type: 'RECEIPT',
            status: 'POSTED',
            sourceWarehouseId: null,
            targetWarehouseId: W1,
            occurredAt: 't',
          },
          {
            id: 'x',
            documentNo: 'RC-2',
            type: 'RECEIPT',
            status: 'POSTED',
            sourceWarehouseId: null,
            targetWarehouseId: 'other',
            occurredAt: 't',
          },
        ],
        page: { hasMore: false },
      })),
    };
    const { svc } = make(client);
    const res = await svc.listDocuments({ warehouseId: 1, from: '2026-12-01' });
    expect(res.data).toHaveLength(1);
    expect(res.data[0]).toMatchObject({
      documentNo: 'RC-1',
      typeLabel: 'Nhập mua',
      warehouseId: 1,
      warehouseName: 'Kho HCM',
    });
    expect((client.get.mock.calls[0] as unknown[])[1]).toMatchObject({
      from: '2026-12-01T00:00:00.000+07:00',
    });
  });

  it('hides expected quantities for users without approve permission', async () => {
    const st = {
      id: ST,
      stocktakeNo: 'ST-1',
      status: 'COUNTING',
      warehouseId: W1,
      freezeMode: 'BLOCK_MOVEMENTS',
      createdAt: 't',
      lines: [
        {
          id: 'l1',
          lineNo: 1,
          sku: 'KD-V-176',
          batchId: null,
          systemQuantity: '5',
          countedQuantity: '4',
          difference: '-1',
        },
      ],
    };
    const client = { get: jest.fn(async () => st) };
    const { svc } = make(client);
    const blind = await svc.getStocktake(ST, { id: 2, permissions: ['inventory.stocktake'] });
    expect(blind).toMatchObject({
      blind: true,
      canApprove: false,
      freeze: true,
      statusLabel: 'Đang đếm',
    });
    expect(blind.lines[0]).toMatchObject({
      productName: 'iPhone',
      expectedQuantity: null,
      countedQuantity: 4,
      difference: null,
    });
    const full = await svc.getStocktake(ST, {
      id: 1,
      permissions: ['inventory.stocktake.approve'],
    });
    expect(full.lines[0]).toMatchObject({ expectedQuantity: 5, difference: -1 });
  });

  it('posts adjustments with platform decimals and refreshes the read model', async () => {
    const client = {
      post: jest.fn(async () => ({
        document: {
          id: DOC,
          documentNo: 'AD-1',
          type: 'ADJUSTMENT',
          status: 'POSTED',
          sourceWarehouseId: W1,
          targetWarehouseId: null,
          occurredAt: 't',
        },
        movements: [
          { sku: 'KD-V-176', warehouseId: W1, movementType: 'ADJUST_OUT', quantity: '2' },
        ],
      })),
    };
    const { svc, readModel } = make(client);
    const res = await svc.createAdjustment(
      {
        warehouseId: 1,
        reasonCode: 'DAMAGED',
        items: [{ variantId: 176, direction: 'OUT', quantity: 2 }],
      },
      { id: 1, permissions: [] },
      'k1',
    );
    expect(res).toMatchObject({ documentNo: 'AD-1', typeLabel: 'Điều chỉnh' });
    const [path, body, opts] = client.post.mock.calls[0] as unknown as [
      string,
      { lines: Record<string, unknown>[] },
      { idempotencyKey?: string },
    ];
    expect(path).toBe('/v1/stock/adjustments');
    expect(body.lines[0]).toMatchObject({
      externalProductId: 'variant:176',
      quantity: '2',
      direction: 'OUT',
    });
    expect(opts.idempotencyKey).toBe('kido-adjustment-k1');
    expect(readModel.refresh).toHaveBeenCalledWith([{ variantId: 176, warehouseId: 1 }]);
  });

  it('rejects bad reason codes and non-uuid ids', async () => {
    const { svc } = make({});
    await expect(
      svc.createAdjustment(
        fake<Parameters<WarehouseOpsService['createAdjustment']>[0]>({
          warehouseId: 1,
          reasonCode: 'X',
          items: [],
        }),
        {
          id: 1,
          permissions: [],
        },
      ),
    ).rejects.toThrow();
    await expect(svc.getDocument('1; drop')).rejects.toThrow('không hợp lệ');
  });

  it('refuses when the platform is disabled', async () => {
    const svc = service({ enabled: false });
    await expect(svc.listDocuments({})).rejects.toMatchObject({
      response: { code: 'INVENTORY_PLATFORM_DISABLED' },
    });
  });
});

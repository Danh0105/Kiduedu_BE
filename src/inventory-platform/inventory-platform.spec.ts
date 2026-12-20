import { HttpLike, InventoryPlatformClient } from './platform-client';
import type { InventoryPlatformConfig } from './inventory-platform.config';
import { PlatformError } from './platform-errors';
import {
  buildHistory,
  PlatformMovement,
  money,
  qty,
  toInt,
  transactionTypeOf,
  weightedCostByLine,
} from './inventory-platform.mappers';
import { payloadHash } from './inventory-platform-ops.service';
import { planOpening } from './cutover/cutover.plan';

const cfg = {
  baseUrl: 'http://platform.test',
  tenantId: 't1',
  clientId: 'c',
  clientSecret: 's',
  timeoutMs: 1000,
  enabled: true,
} as unknown as InventoryPlatformConfig;

interface Call {
  url?: string;
  headers: Record<string, string>;
}

function fakeTransport(responses: Array<{ status: number; data: unknown }>) {
  const calls: Call[] = [];
  const http: HttpLike = async (c) => {
    calls.push(c as Call);
    if (String(c.url).includes('/oauth/token'))
      return { status: 200, data: { access_token: 'tok', expires_in: 600 } };
    const r = responses.shift();
    if (!r) throw new Error('no more responses');
    return r;
  };
  return { http, calls };
}

describe('InventoryPlatformClient', () => {
  it('sends tenant, idempotency key and bearer token', async () => {
    const c = new InventoryPlatformClient(cfg);
    const t = fakeTransport([{ status: 201, data: { ok: true } }]);
    c.setTransport(t.http);
    await expect(c.post('/v1/stock/imports', { a: 1 }, { idempotencyKey: 'k1' })).resolves.toEqual({
      ok: true,
    });
    const call = t.calls.find((x) => x.url === '/v1/stock/imports');
    expect(call?.headers['Idempotency-Key']).toBe('k1');
    expect(call?.headers['X-Tenant-Id']).toBe('t1');
    expect(call?.headers.Authorization).toBe('Bearer tok');
  });

  it('retries transient 503 with the same idempotency key', async () => {
    const c = new InventoryPlatformClient(cfg);
    const t = fakeTransport([
      { status: 503, data: { error: { code: 'UNAVAILABLE', message: 'x' } } },
      { status: 201, data: { ok: 1 } },
    ]);
    c.setTransport(t.http);
    await c.post('/v1/stock/exports', {}, { idempotencyKey: 'same', attempts: 3 });
    const keys = t.calls
      .filter((x) => x.url === '/v1/stock/exports')
      .map((x) => x.headers['Idempotency-Key']);
    expect(keys).toEqual(['same', 'same']);
  });

  it('does not retry a definitive 409 and maps it to PlatformError', async () => {
    const c = new InventoryPlatformClient(cfg);
    const t = fakeTransport([
      {
        status: 409,
        data: { error: { code: 'INSUFFICIENT_STOCK', message: 'no', details: { lines: [] } } },
      },
    ]);
    c.setTransport(t.http);
    const err = (await c.post('/v1/stock/exports', {}).catch((e: unknown) => e)) as PlatformError;
    expect(err).toBeInstanceOf(PlatformError);
    expect(err.code).toBe('INSUFFICIENT_STOCK');
    expect(err.transient).toBe(false);
    expect(err.getStatus()).toBe(409);
    expect(t.calls.filter((x) => x.url === '/v1/stock/exports')).toHaveLength(1);
  });

  it('follows cursor pagination in list()', async () => {
    const c = new InventoryPlatformClient(cfg);
    const t = fakeTransport([
      { status: 200, data: { data: [1, 2], page: { hasMore: true, nextCursor: 'n' } } },
      { status: 200, data: { data: [3], page: { hasMore: false } } },
    ]);
    c.setTransport(t.http);
    await expect(c.list('/v1/ledger')).resolves.toEqual([1, 2, 3]);
  });
});

describe('PlatformError', () => {
  it('turns platform 5xx/network into 502 INVENTORY_PLATFORM_ERROR', () => {
    const e = new PlatformError(0, 'NETWORK_ERROR', 'down');
    expect(e.getStatus()).toBe(502);
    expect((e.getResponse() as { code?: string }).code).toBe('INVENTORY_PLATFORM_ERROR');
    expect(e.transient).toBe(true);
  });
});

describe('mappers', () => {
  it('maps movement types to legacy transaction types', () => {
    expect(transactionTypeOf('IN', 'RECEIPT')).toBe('IMPORT');
    expect(transactionTypeOf('IN', 'OPENING')).toBe('OPENING');
    expect(transactionTypeOf('IN', 'CUSTOMER_RETURN')).toBe('RETURN');
    expect(transactionTypeOf('OUT', 'ISSUE')).toBe('EXPORT');
    expect(transactionTypeOf('TRANSFER_OUT')).toBe('TRANSFER_OUT');
    expect(transactionTypeOf('TRANSFER_IN')).toBe('TRANSFER_IN');
  });

  it('recomputes running stock per warehouse, newest first', () => {
    const rows = buildHistory(
      7,
      [
        {
          seq: '1',
          warehouseId: 'A',
          movementType: 'IN',
          documentType: 'RECEIPT',
          quantity: '10',
        } as PlatformMovement,
        {
          seq: '2',
          warehouseId: 'A',
          movementType: 'TRANSFER_OUT',
          documentType: 'TRANSFER',
          quantity: '-4',
        } as PlatformMovement,
        {
          seq: '3',
          warehouseId: 'B',
          movementType: 'TRANSFER_IN',
          documentType: 'TRANSFER',
          quantity: '4',
        } as PlatformMovement,
      ],
      (id) => (id === 'A' ? 1 : 2),
    );
    expect(
      rows.map((r) => [r.transactionType, r.warehouseId, r.stockBefore, r.stockAfter]),
    ).toEqual([
      ['TRANSFER_IN', 2, 0, 4],
      ['TRANSFER_OUT', 1, 10, 6],
      ['IMPORT', 1, 0, 10],
    ]);
  });

  it('computes weighted cost per line, null when a batch cost is unknown', () => {
    const costs: Record<string, number> = { b1: 10, b2: 20 };
    const m = weightedCostByLine(
      [
        { lineNo: 1, batchId: 'b1', quantity: '-1' },
        { lineNo: 1, batchId: 'b2', quantity: '-3' },
        { lineNo: 2, batchId: 'bx', quantity: '-1' },
      ],
      (b) => costs[b],
    );
    expect(m.get(1)).toBe(17.5);
    expect(m.get(2)).toBeNull();
  });

  it('formats quantities and money', () => {
    expect(qty(3)).toBe('3');
    expect(toInt('5.000000')).toBe(5);
    expect(money(null)).toBeUndefined();
  });

  it('payloadHash is stable across key order', () => {
    expect(payloadHash({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(
      payloadHash({ b: [1, { d: 3, c: 2 }], a: 1 }),
    );
  });
});

describe('cutover planOpening', () => {
  it('splits stock into legacy lots (LB-) and an OPENING remainder', () => {
    const { perWarehouse, exceptions } = planOpening(
      [
        { variant_id: 1, warehouse_id: 1, stock_quantity: 10 },
        { variant_id: 2, warehouse_id: 1, stock_quantity: -2 },
      ],
      [
        { batch_id: 5, variant_id: 1, unit_cost: '100', remaining_quantity: 6, warehouse_id: 1 },
        { batch_id: 3, variant_id: 1, unit_cost: '90', remaining_quantity: 2, warehouse_id: 1 },
      ],
      new Map([[1, 120]]),
    );
    expect(perWarehouse.get(1)).toEqual([
      { variantId: 1, quantity: 2, batchNumber: 'LB-3', unitCost: 90, legacyBatchId: 3 },
      { variantId: 1, quantity: 6, batchNumber: 'LB-5', unitCost: 100, legacyBatchId: 5 },
      { variantId: 1, quantity: 2, batchNumber: 'OPENING-W1', unitCost: 120, legacyBatchId: null },
    ]);
    expect(exceptions[0]).toContain('negative stock');
  });
});

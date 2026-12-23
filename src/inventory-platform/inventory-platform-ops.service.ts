import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { InventoryPlatformOp, PlatformOpKind } from './entities/inventory-platform-op.entity';
import { InventoryPlatformClient, PlatformRequestOptions } from './platform-client';
import { inventoryPending, PlatformError, toHttpException } from './platform-errors';

export interface OpSpec {
  key: string;
  kind: PlatformOpKind;
  localRef: string | number;
  method: 'POST' | 'PATCH';
  path: string;
  payload: Record<string, unknown>;
  context?: Record<string, unknown>;
}

/** Response of a posted mutation (document endpoints return { document, movements }). */
export interface PlatformOpResponse {
  id?: string;
  document?: { id?: string; documentNo?: string; postedAt?: string } | null;
  movements?: unknown[];
}

export interface OpHandler {
  /** Runs inside a transaction that holds the op row FOR UPDATE; apply local effects of a posted document. */
  finalize(
    manager: EntityManager,
    op: InventoryPlatformOp,
    response: PlatformOpResponse | null | undefined,
  ): Promise<unknown>;
  /** Runs inside a transaction when the platform rejected the request for good (4xx). Undo local intent. */
  reject?(manager: EntityManager, op: InventoryPlatformOp, error: PlatformError): Promise<void>;
  /** Runs after commit (e.g. refresh read-model). Failures are logged only. */
  afterCommit?(
    op: InventoryPlatformOp,
    response: PlatformOpResponse | null | undefined,
  ): Promise<void>;
  /** Maps platform INSUFFICIENT_STOCK lines back to local ids for the error body. */
  resolveLine?: Parameters<typeof toHttpException>[1];
}

export type BeginState = 'new' | 'resume' | 'posted';

const LEASE_SECONDS = 120;
/** Platform keeps idempotency keys 168h; stop auto-resending well before that. */
const MAX_AUTO_AGE_HOURS = 150;

export function payloadHash(payload: unknown): string {
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

/**
 * Durable journal for writes to the Inventory Platform (DESIGN v2 D4/D5).
 * 1. begin(): inside the caller's transaction, record the intent (PENDING + lease).
 * 2. dispatch(): after commit, send with Idempotency-Key = op_key; finalize locally under FOR UPDATE.
 * Transient failures keep the op PENDING; the reconciliation loop re-sends the same payload (roll-forward).
 */
@Injectable()
export class InventoryPlatformOpsService {
  private readonly logger = new Logger(InventoryPlatformOpsService.name);
  private readonly handlers = new Map<string, OpHandler>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly client: InventoryPlatformClient,
  ) {}

  register(kind: PlatformOpKind, handler: OpHandler) {
    this.handlers.set(kind, handler);
  }

  async findByKey(key: string, manager: EntityManager | DataSource = this.dataSource) {
    return manager.getRepository(InventoryPlatformOp).findOne({ where: { opKey: key } });
  }

  /** Pending op for a local reference (used to block conflicting actions, e.g. cancelling an order being shipped). */
  async hasPending(manager: EntityManager, kind: PlatformOpKind, localRef: string | number) {
    const [row]: unknown[] = await manager.query(
      `SELECT 1 FROM inventory_platform_ops WHERE kind = $1 AND local_ref = $2 AND status IN ('PENDING','NEEDS_ATTENTION') LIMIT 1`,
      [kind, String(localRef)],
    );
    return Boolean(row);
  }

  async begin(
    manager: EntityManager,
    spec: OpSpec,
  ): Promise<{ state: BeginState; op: InventoryPlatformOp }> {
    const hash = payloadHash(spec.payload);
    const inserted: { id: string }[] = await manager.query(
      `INSERT INTO inventory_platform_ops (op_key, kind, local_ref, method, path, payload, payload_hash, context, status, lease_until)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, 'PENDING', now() + ($9 || ' seconds')::interval)
       ON CONFLICT (op_key) DO NOTHING RETURNING id`,
      [
        spec.key,
        spec.kind,
        String(spec.localRef),
        spec.method,
        spec.path,
        JSON.stringify(spec.payload),
        hash,
        JSON.stringify(spec.context ?? {}),
        String(LEASE_SECONDS),
      ],
    );
    const repo = manager.getRepository(InventoryPlatformOp);
    if (inserted.length) {
      return { state: 'new', op: (await repo.findOneByOrFail({ id: inserted[0].id }))! };
    }
    const op = await repo.findOne({
      where: { opKey: spec.key },
      lock: { mode: 'pessimistic_write' },
    });
    if (!op) throw new ConflictException('Inventory operation vanished, retry');
    if (op.status === 'REJECTED') {
      // The platform did not keep the key of a rejected request: the same key may be reused with a new payload.
      Object.assign(op, {
        payload: spec.payload,
        payloadHash: hash,
        context: spec.context ?? {},
        localRef: String(spec.localRef),
        status: 'PENDING',
        lastError: null,
        leaseUntil: new Date(Date.now() + LEASE_SECONDS * 1000),
      });
      await repo.save(op);
      return { state: 'resume', op };
    }
    if (op.payloadHash !== hash) {
      throw new ConflictException({
        statusCode: 409,
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'Idempotency-Key đã dùng cho một yêu cầu khác',
      });
    }
    if (op.status === 'POSTED') return { state: 'posted', op };
    if (op.status === 'NEEDS_ATTENTION') {
      throw new ConflictException({
        statusCode: 409,
        code: 'INVENTORY_NEEDS_ATTENTION',
        message: 'Thao tác kho cần kiểm tra thủ công',
      });
    }
    if (op.leaseUntil && op.leaseUntil.getTime() > Date.now()) throw inventoryPending();
    op.leaseUntil = new Date(Date.now() + LEASE_SECONDS * 1000);
    await repo.save(op);
    return { state: 'resume', op };
  }

  /** Send the op and apply its local effects. Returns the handler's finalize() result (or the stored one). */
  async dispatch(opId: string): Promise<unknown> {
    const repo = this.dataSource.getRepository(InventoryPlatformOp);
    const op = await repo.findOneByOrFail({ id: opId });
    if (op.status === 'POSTED') return op.result;
    const handler = this.handlers.get(op.kind);
    if (!handler) throw new Error(`No inventory op handler for kind ${op.kind}`);

    let response: PlatformOpResponse | null | undefined;
    try {
      const opts: PlatformRequestOptions = {
        idempotencyKey: op.opKey,
        actorId: (op.context?.actorId as string | undefined) ?? null,
      };
      response =
        op.method === 'PATCH'
          ? await this.client.patch<PlatformOpResponse | null>(op.path, op.payload, opts)
          : await this.client.post<PlatformOpResponse | null>(op.path, op.payload, opts);
    } catch (e) {
      const err =
        e instanceof PlatformError
          ? e
          : new PlatformError(0, 'NETWORK_ERROR', (e as Error)?.message ?? String(e));
      if (err.transient) {
        await repo.update(
          { id: op.id, status: 'PENDING' },
          {
            attempts: op.attempts + 1,
            lastError: `${err.code}: ${err.message}`.slice(0, 2000),
            leaseUntil: new Date(Date.now() + 30_000),
          },
        );
        throw inventoryPending();
      }
      const status = err.code === 'IDEMPOTENCY_KEY_REUSED' ? 'NEEDS_ATTENTION' : 'REJECTED';
      await this.dataSource.transaction(async (m) => {
        const locked = await m
          .getRepository(InventoryPlatformOp)
          .findOne({ where: { id: op.id }, lock: { mode: 'pessimistic_write' } });
        if (!locked || locked.status !== 'PENDING') return;
        if (status === 'REJECTED') await handler.reject?.(m, locked, err);
        locked.status = status;
        locked.attempts += 1;
        locked.lastError = `${err.code}: ${err.message}`.slice(0, 2000);
        locked.result = {
          error: { code: err.code, message: err.message, details: err.details ?? null },
        };
        await m.save(locked);
      });
      throw toHttpException(err, handler.resolveLine);
    }

    let result: unknown;
    let finalized: InventoryPlatformOp | null = null;
    await this.dataSource.transaction(async (m) => {
      const locked = await m
        .getRepository(InventoryPlatformOp)
        .findOne({ where: { id: op.id }, lock: { mode: 'pessimistic_write' } });
      if (!locked) throw new Error('Inventory op disappeared');
      if (locked.status === 'POSTED') {
        result = locked.result;
        return;
      }
      result = await handler.finalize(m, locked, response);
      locked.status = 'POSTED';
      locked.attempts += 1;
      locked.lastError = null;
      locked.leaseUntil = null;
      locked.platformDocumentId = response?.document?.id ?? response?.id ?? null;
      locked.result = (result ?? null) as Record<string, unknown> | null;
      await m.save(locked);
      finalized = locked;
    });
    if (finalized && handler.afterCommit) {
      try {
        await handler.afterCommit(finalized, response);
      } catch (e) {
        this.logger.warn(`afterCommit failed for op ${op.opKey}: ${(e as Error)?.message ?? e}`);
      }
    }
    return result;
  }

  /** Re-send ops whose lease expired (crash/timeout). Called by the reconciliation loop. */
  async resumeStale(limit = 20): Promise<{ resumed: number; failed: number; flagged: number }> {
    // UPDATE … RETURNING qua TypeORM trả [rows, số dòng], khác với SELECT / INSERT.
    const [claimed]: [{ id: string; created_at: Date }[], number] = await this.dataSource.query(
      `UPDATE inventory_platform_ops SET lease_until = now() + ($1 || ' seconds')::interval, updated_at = now()
        WHERE id IN (SELECT id FROM inventory_platform_ops
                      WHERE status = 'PENDING' AND (lease_until IS NULL OR lease_until < now())
                      ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED)
        RETURNING id, created_at`,
      [String(LEASE_SECONDS), limit],
    );
    let resumed = 0;
    let failed = 0;
    let flagged = 0;
    for (const row of claimed) {
      const ageHours = (Date.now() - new Date(row.created_at).getTime()) / 3_600_000;
      if (ageHours > MAX_AUTO_AGE_HOURS) {
        await this.dataSource.query(
          `UPDATE inventory_platform_ops SET status = 'NEEDS_ATTENTION', last_error = coalesce(last_error, '') || ' | auto-resend window exceeded' WHERE id = $1 AND status = 'PENDING'`,
          [row.id],
        );
        this.logger.error(
          `Inventory op ${row.id} pending for ${ageHours.toFixed(0)}h -> NEEDS_ATTENTION`,
        );
        flagged++;
        continue;
      }
      try {
        await this.dispatch(row.id);
        resumed++;
      } catch (e) {
        failed++;
        this.logger.warn(`Resume of inventory op ${row.id} failed: ${(e as Error)?.message ?? e}`);
      }
    }
    return { resumed, failed, flagged };
  }
}

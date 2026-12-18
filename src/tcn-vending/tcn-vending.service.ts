import {
  BadRequestException, ConflictException, Injectable, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { DataSource, EntityManager } from 'typeorm';
import type { NotifyBillRequestDto } from '../viettinbank/notify-bill/notify-bill-request.dto';

const directory = '/etc/tcn-kido-commerce';
const source = 'TCN_VENDING';

type VendingOrder = {
  id: number;
  source: typeof source;
  external_order_id: string;
  device_id: string;
  product_code: string;
  quantity: number;
  amount: string;
  cust_code: string;
  payment_status: 'Pending' | 'Paid';
  bank_trans_id: string | null;
};

function orderId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 && String(id) === value ? id : null;
}

@Injectable()
export class TcnVendingService {
  constructor(private readonly db: DataSource) {}

  enabled() {
    try {
      return parseEnv(readFileSync(directory + '/config.env', 'utf8')).TCN_MERCHANT_APPROVED === 'true';
    } catch {
      return false;
    }
  }

  authorize(header?: string) {
    let token = '';
    try { token = readFileSync(directory + '/api.token', 'utf8').trim(); } catch {}
    if (!/^[a-f0-9]{64}$/.test(token)) throw new ServiceUnavailableException();
    const expected = Buffer.from('Bearer ' + token);
    const actual = Buffer.from(header ?? '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new UnauthorizedException();
    }
  }

  requireEnabled() {
    if (!this.enabled()) throw new ServiceUnavailableException('TCN VietQR pending merchant approval');
  }

  async create(header: string | undefined, idempotencyKey: string | undefined, payload: unknown) {
    this.authorize(header);
    this.requireEnabled();
    const b = (payload ?? {}) as Record<string, unknown>;
    const { externalOrderId, amount, productCode, quantity, deviceId } = b;
    const prefix = process.env.VTB_ACCOUNT ?? '';
    if (!/^[A-Za-z0-9]+$/.test(prefix)) throw new ServiceUnavailableException();
    if (b.source !== source || b.paymentMethod !== 'vietqr' ||
        typeof externalOrderId !== 'string' || !/^[1-9]\d{0,15}$/.test(externalOrderId) ||
        idempotencyKey !== source + ':' + externalOrderId ||
        typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1 ||
        quantity !== 1 || typeof productCode !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(productCode) ||
        typeof deviceId !== 'string' || !/^[a-z0-9-]{1,64}$/.test(deviceId)) {
      throw new BadRequestException('Invalid TCN vending order');
    }
    const [row]: VendingOrder[] = await this.db.query(
      `INSERT INTO public.tcn_vending_orders
          (id, external_order_id, device_id, product_code, quantity, amount, cust_code)
        SELECT id, $1, $2, $3, $4, $5, $6 || id::text
        FROM (SELECT nextval(pg_get_serial_sequence('public.orders', 'id'))::int AS id) allocated
        ON CONFLICT (external_order_id) DO UPDATE SET external_order_id = EXCLUDED.external_order_id
        RETURNING *`,
      [externalOrderId, deviceId, productCode, quantity, amount, prefix],
    );
    if (Number(row.amount) !== amount || row.device_id !== deviceId || row.product_code !== productCode ||
        row.quantity !== quantity) throw new ConflictException('TCN order already exists');
    return this.details(row);
  }

  async byId(id: number): Promise<VendingOrder | undefined> {
    if (orderId(String(id)) === null) return undefined;
    const [row] = await this.db.query('SELECT * FROM public.tcn_vending_orders WHERE id = $1', [id]);
    return row;
  }

  async byCustCode(custCode: string | undefined, legacyPrefix: string): Promise<VendingOrder | undefined> {
    if (!custCode) return undefined;
    const legacyId = custCode.startsWith(legacyPrefix) ? orderId(custCode.slice(legacyPrefix.length)) : null;
    const [row] = await this.db.query(
      `SELECT * FROM public.tcn_vending_orders
       WHERE cust_code = $1 OR id = $2
       ORDER BY (cust_code = $1) DESC LIMIT 1`, [custCode, legacyId],
    );
    return row;
  }

  details(row: VendingOrder) {
    return { id: row.id, orderId: row.id, source: row.source, paymentMethod: 'vietqr',
      paymentStatus: row.payment_status, totalAmount: Number(row.amount), bankTransId: row.bank_trans_id };
  }

  async withBankLock<T>(bankTransId: string | undefined, action: (manager: EntityManager) => Promise<T>) {
    return this.db.transaction(async manager => {
      if (bankTransId) await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [bankTransId]);
      return action(manager);
    });
  }

  async hasBankTransId(manager: EntityManager, bankTransId: string) {
    const [row] = await manager.query(
      'SELECT 1 FROM public.tcn_vending_orders WHERE bank_trans_id = $1', [bankTransId],
    );
    return Boolean(row);
  }

  async receive(manager: EntityManager, row: VendingOrder, dto: NotifyBillRequestDto): Promise<[string, string]> {
    if (dto.providerId !== '9752' || !dto.transId || !dto.transTime) return ['01', 'Sai du lieu giao dich'];
    const amount = String(dto.amount);
    if (dto.currencyCode !== 'VND' || !/^\d+$/.test(amount) || Number(amount) !== Number(row.amount)) {
      return ['05', 'Sai so tien'];
    }
    const bankId = dto.bankTransId;
    if (!bankId || bankId !== bankId.trim() || bankId.length > 50) return ['06', 'Sai bankTransId'];
    const [current] = await manager.query(
      'SELECT bank_trans_id FROM public.tcn_vending_orders WHERE id = $1 FOR UPDATE', [row.id],
    );
    if (current.bank_trans_id === bankId) return ['00', 'Already processed'];
    const [legacy] = await manager.query('SELECT 1 FROM public.orders WHERE bank_trans_id = $1', [bankId]);
    if (current.bank_trans_id || legacy || await this.hasBankTransId(manager, bankId)) {
      return ['04', 'Giao dich trung'];
    }
    await manager.query(
      `UPDATE public.tcn_vending_orders SET payment_status = 'Paid', bank_trans_id = $2, paid_at = now()
       WHERE id = $1`, [row.id, bankId],
    );
    return ['00', 'Thanh cong'];
  }
}

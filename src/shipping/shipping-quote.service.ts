import { HttpException, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Order } from 'src/orders/entities/order.entity';
import { addDays, backorderDays } from 'src/orders/stock-shortage';
import { GhnClient, type Parcel, type Recipient } from './ghn.client';

export interface QuoteLine {
  variantId: number;
  quantity: number;
}

export type ShippingQuote =
  | { available: true; fee: number; expectedDeliveryTime: string | null }
  | { available: false; reason: 'MISSING_SIZE' | 'OVERSIZE' | 'UNAVAILABLE' };

interface SizeRow {
  id: number;
  weight: number | null;
  length: number | null;
  width: number | null;
  height: number | null;
}

/** Giới hạn một kiện của GHN. */
const MAX_WEIGHT_GRAM = 50_000;
const MAX_SIDE_CM = 200;

/** Báo phí ship dự kiến. Không có phí (thiếu cân nặng, GHN lỗi) thì vẫn đặt hàng được. */
@Injectable()
export class ShippingQuoteService {
  private readonly logger = new Logger(ShippingQuoteService.name);

  constructor(
    private readonly db: DataSource,
    private readonly ghn: GhnClient,
  ) {}

  async quote(lines: QuoteLine[], to: Recipient): Promise<ShippingQuote> {
    if (!this.ghn.enabled) return { available: false, reason: 'UNAVAILABLE' };
    const parcel = await this.parcelOf(lines);
    if (typeof parcel === 'string') return { available: false, reason: parcel };
    try {
      const result = await this.ghn.preview({ parcel, to, content: 'Đơn hàng KIDO EDU' });
      return {
        available: true,
        fee: result.total_fee,
        expectedDeliveryTime: result.expected_delivery_time ?? null,
      };
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      this.logger.warn(`Không báo được phí ship: ${error.message}`);
      return { available: false, reason: 'UNAVAILABLE' };
    }
  }

  /** Báo phí cho trang thanh toán: ngày giao đã cộng số ngày hẹn thêm khi hết hàng. */
  async quoteForCheckout(lines: QuoteLine[], to: Recipient) {
    const [quote, extraDays] = await Promise.all([
      this.quote(lines, to),
      backorderDays(this.db, lines),
    ]);
    return {
      ...quote,
      ...(quote.available
        ? { expectedDeliveryTime: addDays(quote.expectedDeliveryTime, extraDays) }
        : {}),
      backorderDays: extraDays,
    };
  }

  /** Lưu phí và ngày giao dự kiến lên đơn vừa tạo; chạy nền sau khi đặt hàng. */
  async saveEstimate(order: Order, lines: QuoteLine[]) {
    const { recipientName, recipientPhone, fullAddress, ward, district, city } = order;
    if (!recipientName || !recipientPhone || !fullAddress || !ward || !district || !city) return;
    const quote = await this.quote(lines, {
      name: recipientName,
      phone: recipientPhone,
      address: fullAddress,
      ward,
      district,
      city,
    });
    if (quote.available)
      await this.db.query(
        'UPDATE orders SET shipping_fee_estimate = $1, expected_delivery_at = $2 WHERE id = $3',
        [quote.fee, addDays(quote.expectedDeliveryTime, order.backorderDays), order.id],
      );
  }

  /** Gộp các sản phẩm thành một kiện: xếp chồng theo chiều cao. */
  private async parcelOf(lines: QuoteLine[]): Promise<Parcel | 'MISSING_SIZE' | 'OVERSIZE'> {
    const rows = await this.db.query<SizeRow[]>(
      `SELECT d.product_detail_id AS id, p.weight_gram AS weight, p.length_cm AS length,
              p.width_cm AS width, p.height_cm AS height
         FROM product_details d JOIN products p ON p.product_id = d.product_id
        WHERE d.product_detail_id = ANY($1::int[])`,
      [lines.map((line) => line.variantId)],
    );
    const byId = new Map(rows.map((row) => [Number(row.id), row]));
    const parcel: Parcel = { weightGram: 0, lengthCm: 0, widthCm: 0, heightCm: 0 };
    for (const { variantId, quantity } of lines) {
      const row = byId.get(Number(variantId));
      if (!row?.weight || !row.length || !row.width || !row.height) return 'MISSING_SIZE';
      parcel.weightGram += row.weight * quantity;
      parcel.lengthCm = Math.max(parcel.lengthCm, row.length);
      parcel.widthCm = Math.max(parcel.widthCm, row.width);
      parcel.heightCm += row.height * quantity;
    }
    const oversize =
      parcel.weightGram > MAX_WEIGHT_GRAM ||
      Math.max(parcel.lengthCm, parcel.widthCm, parcel.heightCm) > MAX_SIDE_CM;
    return oversize ? 'OVERSIZE' : parcel;
  }
}

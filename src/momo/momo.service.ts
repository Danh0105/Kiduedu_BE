import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import * as crypto from 'crypto';
import { DataSource } from 'typeorm';
import { Order } from '../orders/entities/order.entity';
import { OrderStatus } from '../orders/order-status.enum';
import { Payment, PAYMENT_PROVIDER, PAYMENT_STATUS } from '../payments/payment.entity';
import { MomoIpnDto } from './momo.dto';

interface MomoCreateResponse {
  resultCode?: number;
  message?: string;
  payUrl?: string;
  deeplink?: string;
  qrCodeUrl?: string;
}

export interface MomoPaymentUrlResponse {
  payUrl: string;
  deeplink?: string;
  qrCodeUrl?: string;
}

/**
 * Thanh toán đơn qua MoMo (theo luồng MBH):
 * - Tạo link: số tiền lấy từ đơn trong DB (không tin client), chỉ cho đơn đang chờ và chưa thanh toán.
 * - IPN: kiểm tra partnerCode + chữ ký + số tiền, chống xử lý trùng theo transId,
 *   ghi nhật ký vào payments rồi mới đánh dấu đơn Paid. Thất bại: chỉ ghi nhật ký, đơn giữ nguyên để trả lại.
 * Mã đơn gửi MoMo: "<orderId>_<timestamp>" (FE /payment-result và /orders/by-code tách theo "_").
 */
@Injectable()
export class MomoService {
  private readonly logger = new Logger(MomoService.name);
  private readonly endpoint: string;
  private readonly partnerCode: string;
  private readonly accessKey: string;
  private readonly secretKey: string;
  private readonly returnUrl: string;
  private readonly notifyUrl: string;

  constructor(
    config: ConfigService,
    private readonly ds: DataSource,
  ) {
    this.endpoint = config.get<string>(
      'MOMO_ENDPOINT',
      'https://payment.momo.vn/v2/gateway/api/create',
    );
    this.partnerCode = config.get<string>('MOMO_PARTNER_CODE', '');
    this.accessKey = config.get<string>('MOMO_ACCESS_KEY', '');
    this.secretKey = config.get<string>('MOMO_SECRET_KEY', '');
    this.returnUrl = config.get<string>(
      'MOMO_RETURN_URL',
      'https://www.kidoedu.edu.vn/payment-result',
    );
    this.notifyUrl = config.get<string>(
      'MOMO_NOTIFY_URL',
      'https://kidoedu.vn/momo/payment-notify',
    );
  }

  /* ========================================================= TẠO LINK */
  async createPayment(orderId: number): Promise<MomoPaymentUrlResponse> {
    this.assertReady();
    if (!Number.isSafeInteger(orderId) || orderId < 1)
      throw new BadRequestException('Mã đơn hàng không hợp lệ');
    const order = await this.ds.getRepository(Order).findOne({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
    if (order.paymentStatus === 'Paid')
      throw new BadRequestException('Đơn hàng đã được thanh toán');
    if (String(order.status) !== String(OrderStatus.Pending))
      throw new BadRequestException('Đơn hàng không còn ở trạng thái chờ thanh toán');

    const amount = this.normalizeAmount(order.totalAmount);
    const requestId = `REQ-${Date.now()}-${crypto.randomInt(10000)}`;
    const momoOrderId = `${order.id}_${Date.now()}`;
    const orderInfo = `Thanh toán đơn hàng ${order.id}`;
    const requestType = 'captureWallet';
    const extraData = '';

    const signature = this.sign(
      `accessKey=${this.accessKey}&amount=${amount}&extraData=${extraData}&ipnUrl=${this.notifyUrl}` +
        `&orderId=${momoOrderId}&orderInfo=${orderInfo}&partnerCode=${this.partnerCode}` +
        `&redirectUrl=${this.returnUrl}&requestId=${requestId}&requestType=${requestType}`,
    );

    let data: MomoCreateResponse | undefined;
    try {
      const res = await axios.post<MomoCreateResponse>(this.endpoint, {
        partnerCode: this.partnerCode,
        accessKey: this.accessKey,
        requestId,
        amount,
        orderId: momoOrderId,
        orderInfo,
        redirectUrl: this.returnUrl,
        ipnUrl: this.notifyUrl,
        requestType,
        extraData,
        autoCapture: true,
        lang: 'vi',
        signature,
      });
      data = res.data;
    } catch (err) {
      data = axios.isAxiosError<MomoCreateResponse>(err) ? err.response?.data : undefined;
      if (!data) {
        this.logger.error(`Không gọi được MoMo: ${(err as Error)?.message}`);
        throw new BadRequestException('Không kết nối được MoMo, vui lòng thử lại');
      }
    }
    if (Number(data?.resultCode) !== 0 || !data?.payUrl) {
      const msg = `MoMo lỗi ${data?.resultCode ?? '?'}: ${data?.message ?? 'không tạo được link'}`;
      this.logger.error(`${msg} (đơn ${order.id})`);
      throw new BadRequestException(msg);
    }
    return {
      payUrl: data.payUrl,
      deeplink: data.deeplink,
      qrCodeUrl: data.qrCodeUrl,
    };
  }

  /* ========================================================= IPN */
  async processIpn(body: MomoIpnDto): Promise<void> {
    this.assertReady();
    if (body.partnerCode !== this.partnerCode) throw new BadRequestException('Invalid partnerCode');
    const expected = this.sign(
      `accessKey=${this.accessKey}&amount=${body.amount}&extraData=${body.extraData ?? ''}` +
        `&message=${body.message}&orderId=${body.orderId}&orderInfo=${body.orderInfo}` +
        `&orderType=${body.orderType}&partnerCode=${body.partnerCode}&payType=${body.payType}` +
        `&requestId=${body.requestId}&responseTime=${body.responseTime}` +
        `&resultCode=${body.resultCode}&transId=${body.transId}`,
    );
    if (!this.validSignature(body.signature, expected)) {
      this.logger.error(`MoMo IPN sai chữ ký (orderId ${body.orderId})`);
      throw new BadRequestException('Invalid signature');
    }

    const orderId = Number(String(body.orderId).split('_')[0]);
    if (!Number.isSafeInteger(orderId) || orderId < 1)
      throw new BadRequestException('Invalid MoMo orderId');
    const transId = String(body.transId);
    const paidAmount = this.normalizeAmount(body.amount);
    const success = Number(body.resultCode) === 0;

    await this.ds.transaction(async (m) => {
      const order = await m.findOne(Order, {
        where: { id: orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) throw new NotFoundException('Order not found');

      const existing = await m.findOne(Payment, {
        where: { provider: PAYMENT_PROVIDER.MOMO, transId },
      });
      if (existing) {
        // MoMo gửi lại cùng giao dịch → đã xử lý.
        if (existing.orderId === orderId) return;
        throw new BadRequestException('MoMo transaction already processed');
      }

      const log = (status: string, message: string) =>
        m.save(
          m.create(Payment, {
            orderId,
            provider: PAYMENT_PROVIDER.MOMO,
            transId,
            amount: String(paidAmount),
            status,
            message,
            rawIpn: body,
          }),
        );

      if (!success) {
        this.logger.warn(`MoMo thanh toán thất bại đơn ${orderId}: ${body.message}`);
        await log(PAYMENT_STATUS.FAILED, body.message);
        return;
      }
      if (order.paymentStatus === 'Paid')
        throw new BadRequestException('Order already paid by another transaction');
      if (String(order.status) === String(OrderStatus.Cancelled))
        throw new BadRequestException('Order is cancelled');
      if (paidAmount !== Number(order.totalAmount))
        throw new BadRequestException('MoMo payment amount does not match order');

      await log(PAYMENT_STATUS.SUCCESS, body.message);
      order.paymentStatus = 'Paid';
      order.paymentMethod = 'momo';
      order.transId = transId.slice(0, 50);
      await m.save(order);
    });
  }

  /* ========================================================= helpers */
  private assertReady() {
    const missing = Object.entries({
      MOMO_ENDPOINT: this.endpoint,
      MOMO_PARTNER_CODE: this.partnerCode,
      MOMO_ACCESS_KEY: this.accessKey,
      MOMO_SECRET_KEY: this.secretKey,
      MOMO_RETURN_URL: this.returnUrl,
      MOMO_NOTIFY_URL: this.notifyUrl,
    })
      .filter(([, v]) => !v)
      .map(([k]) => k);
    if (missing.length)
      throw new InternalServerErrorException(`Missing MoMo config: ${missing.join(', ')}`);
  }

  private normalizeAmount(value: unknown): number {
    const amount = Number(value);
    if (!Number.isSafeInteger(amount) || amount <= 0)
      throw new BadRequestException('Số tiền MoMo phải là số nguyên dương');
    return amount;
  }

  private sign(raw: string): string {
    return crypto.createHmac('sha256', this.secretKey).update(raw).digest('hex');
  }

  private validSignature(signature: string, expected: string): boolean {
    const a = Buffer.from(String(signature ?? ''), 'hex');
    const b = Buffer.from(expected, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
}

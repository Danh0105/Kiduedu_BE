import { Injectable } from '@nestjs/common';
import { InqBillDataDto, InqBillHeaderDto, InqBillRequestDto } from './inq-bill-request.dto';
import { InqBillResponseDto } from './inq-bill-response.dto';
import { CryptoKeyService } from '../crypto/crypto-key.service';
import { Order } from 'src/orders/entities/order.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TcnVendingService } from '../../tcn-vending/tcn-vending.service';

/** Dữ liệu tối thiểu để dựng phản hồi lỗi (kể cả khi request thiếu header / data). */
interface InqBillErrorSource {
  header: Pick<
    InqBillHeaderDto,
    'msgId' | 'msgType' | 'channelId' | 'providerId' | 'merchantId' | 'productId'
  >;
  data: Partial<InqBillDataDto>;
}

@Injectable()
export class InqBillService {
  constructor(
    private readonly crypto: CryptoKeyService,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly vending: TcnVendingService,
  ) {}

  private now(): string {
    const d = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    return (
      d.getFullYear().toString() +
      pad(d.getMonth() + 1) +
      pad(d.getDate()) +
      pad(d.getHours()) +
      pad(d.getMinutes()) +
      pad(d.getSeconds())
    );
  }

  private n(v: string | number | null | undefined): string {
    return v === null || v === undefined ? '' : String(v);
  }

  async handleInquiry(dto: InqBillRequestDto): Promise<InqBillResponseDto> {
    const header = dto?.header;
    const data = dto?.data;

    // ❗ KHÔNG THROW
    if (!header || !data) {
      return this.buildError(
        {
          header: header ?? {
            msgId: '',
            msgType: '1110',
            channelId: '',
            providerId: '',
            merchantId: '',
            productId: '',
          },
          data: data ?? {},
        },
        '99',
        'Sai cấu trúc dữ liệu',
      );
    }

    if (!data.transId || !data.transTime || !data.custCode) {
      return this.buildError(dto, '99', 'Thiếu dữ liệu bắt buộc');
    }

    const verifyString = this.n(data.transId) + this.n(data.transTime) + this.n(data.custCode);

    if (!this.crypto.verify(verifyString, header.signature)) {
      return this.buildError(dto, '01', 'Sai chữ ký');
    }

    const PREFIX = '1KDEPFZ';
    const vending = await this.vending.byCustCode(data.custCode, PREFIX);
    if (vending) {
      if (header.providerId !== '9752' || header.merchantId !== '9752' || vending.payment_status !== 'Pending') {
        return this.buildError(dto, '02', 'Ma KH/Hoa don khong ton tai');
      }
      return this.buildSuccess(dto, vending.amount);
    }
    const orderId = data.custCode.replace(PREFIX, '');
    const order = await this.orderRepo.findOne({
      where: { id: Number(orderId) },
    });

    if (!order) {
      return this.buildError(dto, '02', 'Ma KH/Hoa don khong ton tai');
    }
    if (order.paymentStatus === 'Paid') {
      return this.buildError(dto, '02', 'Ma KH/Hoa don khong ton tai');
    }
    if (order.paymentStatus === 'Pending') {
      order.transId = data.transId;
      await this.orderRepo.save(order);
    }

    return this.buildSuccess(dto, String(order.totalAmount));
  }

  private buildSuccess(dto: InqBillRequestDto, amount: string): InqBillResponseDto {
    const { header, data } = dto;
    const details = {
      transId: data.transId,
      transTime: data.transTime,
      custCode: data.custCode,
      custName: `TRANVANA_${amount}VND`,
      billId: null,
      amount,
      amountMin: null,
      preseve1: null,
      preseve2: null,
      preseve3: null,
    };

    const errors = {
      errorCode: '00',
      errorDesc: 'Xử lý thành công',
    };

    /* ===== SIGN RESPONSE (THEO SPEC) ===== */
    const signData =
      this.n(details.transId) +
      this.n(details.transTime) +
      this.n(details.custCode) +
      this.n(details.custName) +
      this.n(details.billId) +
      this.n(details.amount) +
      this.n(errors.errorCode);

    return {
      header: {
        msgId: header.msgId,
        msgType: '1110',
        channelId: header.channelId,
        providerId: header.providerId,
        merchantId: header.merchantId,
        productId: header.productId,
        timestamp: this.now(),
        signature: this.crypto.sign(signData),
      },
      data: {
        errors,
        details,
      },
    };
  }

  private buildError(
    dto: InqBillErrorSource,
    errorCode: string,
    errorDesc: string,
  ): InqBillResponseDto {
    const { header, data } = dto;

    const details = {
      transId: data.transId ?? '',
      transTime: data.transTime ?? '',
      custCode: data.custCode ?? '',
      custName: '',
      billId: null,
      amount: '0',
      amountMin: null,
      preseve1: null,
      preseve2: null,
      preseve3: null,
    };

    const signData =
      this.n(details.transId) +
      this.n(details.transTime) +
      this.n(details.custCode) +
      this.n(details.custName) +
      this.n(details.billId) +
      this.n(details.amount) +
      this.n(errorCode);

    return {
      header: {
        msgId: header.msgId,
        msgType: '1110',
        channelId: header.channelId,
        providerId: header.providerId,
        merchantId: header.merchantId,
        productId: header.productId,
        timestamp: this.now(),
        signature: this.crypto.sign(signData),
      },
      data: {
        errors: {
          errorCode,
          errorDesc,
        },
        details,
      },
    };
  }
}

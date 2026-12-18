import { Injectable } from '@nestjs/common';
import { NotifyBillRequestDto } from './notify-bill-request.dto';
import { NotifyBillResponseDto } from './notify-bill-response.dto';
import { CryptoKeyService } from '../crypto/crypto-key.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Order } from 'src/orders/entities/order.entity';
import { EntityManager, Repository } from 'typeorm';
import { TcnVendingService } from '../../tcn-vending/tcn-vending.service';

@Injectable()
export class NotifyBillService {
  constructor(
    private readonly crypto: CryptoKeyService,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly vending: TcnVendingService,
  ) {}

  async handleNotify(dto: NotifyBillRequestDto): Promise<NotifyBillResponseDto> {
    const verifyData =
      dto.transId +
      dto.transTime +
      (dto.custCode ?? '') +
      dto.amount +
      (dto.bankTransId ?? '') +
      dto.remark;

    if (!this.crypto.verify(verifyData, dto.signature)) {
      return this.buildResponse(dto, '01', 'Sai chữ ký');
    }

    const PREFIX = '1KDEPFZ';
    const vending = await this.vending.byCustCode(dto.custCode, PREFIX);
    if (vending) {
      return this.vending.withBankLock(dto.bankTransId, async manager => {
        const [code, description] = await this.vending.receive(manager, vending, dto);
        return this.buildResponse(dto, code, description);
      });
    }
    if (this.vending.enabled()) {
      return this.vending.withBankLock(dto.bankTransId, manager => this.handleLegacy(dto, PREFIX, manager));
    }
    return this.handleLegacy(dto, PREFIX);
  }

  private async handleLegacy(dto: NotifyBillRequestDto, prefix: string, manager?: EntityManager) {
    const repo = manager?.getRepository(Order) ?? this.orderRepo;
    if (!dto.custCode?.startsWith(prefix)) {
      return this.buildResponse(dto, '04', 'Sai custCode');
    }

    const orderId = Number(dto.custCode.slice(prefix.length));
    const order = await repo.findOne({ where: { id: orderId } });

    if (!order) {
      return this.buildResponse(dto, '03', 'Order không tồn tại');
    }

    // chống trùng bankTransId
    const existed = await repo.findOne({
      where: { bankTransId: dto.bankTransId },
    });
    if (existed) {
      return this.buildResponse(dto, '00', 'Already processed');
    }

    if (manager && dto.bankTransId && await this.vending.hasBankTransId(manager, dto.bankTransId)) {
      return this.buildResponse(dto, '04', 'Giao dich trung');
    }

    // check amount
    if (Number(dto.amount) !== Number(order.totalAmount)) {
      return this.buildResponse(dto, '05', 'Sai so tien');
    }

    if (order.paymentStatus === 'Paid') {
      return this.buildResponse(dto, '00', 'Already processed');
    }

    order.paymentStatus = 'Paid';
    if (!dto.bankTransId) {
      return this.buildResponse(dto, '06', 'Thieu bankTransId');
    }
    order.bankTransId = dto.bankTransId;
    await repo.save(order);

    return this.buildResponse(dto, '00', 'Thanh cong');
  }

  private buildResponse(
    dto: NotifyBillRequestDto,
    errorCode: string,
    errorDesc: string,
  ): NotifyBillResponseDto {
    /**
     * Chuỗi ký RESPONSE:
     * transId + errorCode + errorDesc
     */
    const signData = dto.transId + errorCode + errorDesc;

    return {
      transId: dto.transId,
      providerId: dto.providerId,
      errorCode,
      errorDesc,
      signature: this.crypto.sign(signData),
    };
  }
}

import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { MomoService } from './momo.service';
import { CreateMomoPaymentDto, MomoIpnDto } from './momo.dto';

@Controller('momo')
export class MomoController {
  constructor(private readonly momoService: MomoService) {}

  /** Tạo link MoMo cho đơn. Số tiền lấy từ đơn; field amount của FE cũ bị bỏ qua. */
  @Post('create-payment')
  createPayment(@Body() body: CreateMomoPaymentDto) {
    return this.momoService.createPayment(body.orderId);
  }

  /** IPN từ MoMo. Lỗi → 4xx để MoMo gửi lại. */
  @Post('payment-notify')
  @HttpCode(204)
  async momoIpn(@Body() body: MomoIpnDto) {
    await this.momoService.processIpn(body);
  }
}

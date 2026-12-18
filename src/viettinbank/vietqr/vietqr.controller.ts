import { BadRequestException, Body, Controller, Headers, Post } from '@nestjs/common';
import { TcnVendingService } from '../../tcn-vending/tcn-vending.service';
import { VietQrService } from './vietqr.service';

import { GenerateVietQrDto } from './generate-vietqr.dto';

@Controller('vietqr')
export class VietQrController {
  constructor(private readonly service: VietQrService, private readonly vending: TcnVendingService) {}

  @Post('generate')
  async generate(@Body() dto: GenerateVietQrDto, @Headers('authorization') auth?: string) {
    const order = await this.vending.byId(dto.orderId);
    if (order) {
      this.vending.authorize(auth);
      this.vending.requireEnabled();
      if (order.payment_status !== 'Pending' || dto.amount !== Number(order.amount) ||
          dto.purpose !== 'Thanhtoandonhang' + order.id ||
          order.cust_code !== process.env.VTB_ACCOUNT + String(order.id)) {
        throw new BadRequestException('Invalid TCN VietQR request');
      }
      return this.service.generateFromOrder(dto);
    }
    console.log('dto', dto);
    return this.service.generateFromOrder(dto);
  }
}

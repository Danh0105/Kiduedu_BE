import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { PhoneAuthRateLimiter } from 'src/auth/phone-auth-rate-limiter';
import { Public } from 'src/auth/public.decorator';
import type { AuthRequest } from 'src/common/auth/auth-request';
import {
  CancelShipmentDto,
  CreateShipmentDto,
  GhnWebhookDto,
  PrintQueryDto,
  ShippingQuoteDto,
} from './dto/shipping.dto';
import { ShippingQuoteService } from './shipping-quote.service';
import { ShippingService } from './shipping.service';

const sha256 = (value: string) => createHash('sha256').update(value).digest();

@Controller('shipping')
export class ShippingController {
  private readonly limiter = new PhoneAuthRateLimiter();

  constructor(
    private readonly shipping: ShippingService,
    private readonly quotes: ShippingQuoteService,
    private readonly cfg: ConfigService,
  ) {}

  /** Phí ship dự kiến ở trang thanh toán (khách chưa đăng nhập cũng gọi được). */
  @Public()
  @HttpCode(200)
  @Post('quote')
  quote(@Body() { items, address }: ShippingQuoteDto, @Req() req: Request) {
    this.limiter.consume(req.ip ?? '', 'shipping-quote');
    return this.quotes.quoteForCheckout(items, {
      name: address.full_name,
      phone: address.phone_number,
      address: [address.street, address.ward, address.district, address.city].join(', '),
      ward: address.ward,
      district: address.district,
      city: address.city,
    });
  }

  /** GHN gọi khi vận đơn đổi trạng thái; header X-Webhook-Secret khai trong cấu hình webhook GHN. */
  @Public()
  @HttpCode(200)
  @Post('ghn/webhook')
  async webhook(
    @Headers('x-webhook-secret') secret: string | undefined,
    @Body() body: GhnWebhookDto,
  ) {
    const expected = this.cfg.get<string>('GHN_WEBHOOK_SECRET');
    if (!expected) throw new ServiceUnavailableException('Chưa cấu hình webhook GHN');
    if (!timingSafeEqual(sha256(secret ?? ''), sha256(expected))) throw new UnauthorizedException();
    await this.shipping.handleWebhook(body);
    return { success: true };
  }

  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('order.update')
  @Get('orders/:orderId')
  list(@Param('orderId', ParseIntPipe) orderId: number) {
    return this.shipping.listByOrder(orderId);
  }

  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('order.update')
  @HttpCode(200)
  @Post('orders/:orderId/preview')
  preview(@Param('orderId', ParseIntPipe) orderId: number, @Body() body: CreateShipmentDto) {
    return this.shipping.preview(orderId, body);
  }

  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('order.update')
  @Post('orders/:orderId')
  create(
    @Param('orderId', ParseIntPipe) orderId: number,
    @Body() body: CreateShipmentDto,
    @Req() req: AuthRequest,
  ) {
    return this.shipping.create(orderId, body, Number(req.user.user_id));
  }

  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('order.update')
  @HttpCode(200)
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseIntPipe) id: number,
    @Body() { reason }: CancelShipmentDto,
    @Req() req: AuthRequest,
  ) {
    return this.shipping.cancel(id, reason, Number(req.user.user_id));
  }

  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('order.update')
  @Get(':id/print')
  print(@Param('id', ParseIntPipe) id: number, @Query() { size }: PrintQueryDto) {
    return this.shipping.printUrl(id, size);
  }
}

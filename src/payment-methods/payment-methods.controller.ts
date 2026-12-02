import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { Public } from 'src/auth/public.decorator';
import { UpdatePaymentMethodDto } from './dto/update-payment-method.dto';
import { PaymentMethodsService } from './payment-methods.service';

@Controller('payment-methods')
export class PaymentMethodsController {
  constructor(private readonly paymentMethods: PaymentMethodsService) {}

  /** Storefront + admin: every method with its on/off state. */
  @Public()
  @Get()
  list() {
    return this.paymentMethods.list();
  }

  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('shipping.payment.read')
  @Patch(':code')
  update(@Param('code') code: string, @Body() body: UpdatePaymentMethodDto) {
    return this.paymentMethods.setEnabled(code, body.enabled);
  }
}

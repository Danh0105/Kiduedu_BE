// orders.controller.ts
import {
  Controller,
  Post,
  Body,
  Get,
  Headers,
  Param,
  Delete,
  Patch,
  NotFoundException,
  BadRequestException,
  ParseIntPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  OptionalJwtAuthGuard,
  checkoutCustomerId,
  checkoutOptions,
} from 'src/auth/optional-jwt-auth.guard';
import type { CheckoutPrincipal } from 'src/auth/optional-jwt-auth.guard';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { OrdersService } from './orders.service';
import { Public } from '../auth/public.decorator';
import { CheckoutDto } from './dto/checkout.dto';
import { CheckoutService } from './checkout.service';
import { withOrderAlias } from './order-response';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import type { Request } from 'express';
import { GetOrdersQueryDto } from './dto/get-orders-query.dto';
import { OrderRangeQueryDto } from './dto/order-range-query.dto';
import { ConfirmOrderDto } from './dto/confirm-order.dto';

import { TcnVendingService } from '../tcn-vending/tcn-vending.service';

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly checkoutService: CheckoutService,
    private readonly vending: TcnVendingService,
  ) {}
  @Get('overview')
  getOverview() {
    return this.ordersService.getOverview();
  }

  @Get('revenue')
  getRevenue(@Query() { from, to }: OrderRangeQueryDto) {
    return this.ordersService.revenueByDate(from, to);
  }
  @Get('price-chart')
  async getPriceChart(@Query() { from, to }: OrderRangeQueryDto) {
    const data = await this.ordersService.priceChart(from, to);

    return {
      success: true,
      data,
    };
  }
  @Get('profit-by-product')
  getProfitByProduct(@Query() { from, to }: OrderRangeQueryDto) {
    return this.ordersService.profitByProduct(from, to);
  }
  @Get('status')
  getStatusStatistics() {
    return this.ordersService.orderByStatus();
  }

  @Get('payment-method')
  getPaymentMethod() {
    return this.ordersService.paymentMethodStats();
  }
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Post()
  create(@Body() body: CheckoutDto, @Req() req: { user?: CheckoutPrincipal }) {
    return this.checkoutService.checkout(
      body,
      checkoutCustomerId(req.user),
      checkoutOptions(req.user),
    );
  }

  @Get()
  async getOrders(@Query() query: GetOrdersQueryDto) {
    const result = await this.ordersService.findAllPaginated(query.page, query.limit, {
      status: query.status,
      paymentStatus: query.payment_status,
      fromDate: query.from_date,
      toDate: query.to_date,
      minTotal: query.min_total,
      maxTotal: query.max_total,
      q: query.q,
    });

    return {
      success: result.success,
      data: result.data,
      meta: result.meta,
    };
  }

  // ====== LẤY ORDER THEO ID (INT THUẦN) ======
  @Get(':id')
  async findOne(@Param('id', ParseIntPipe) id: number, @Headers('authorization') auth?: string) {
    const vending = await this.vending.byId(id);
    if (vending) {
      this.vending.authorize(auth);
      return this.vending.details(vending);
    }
    return withOrderAlias(await this.ordersService.findOne(id));
  }

  // ====== 🔥 API CHO MOMO (orderCode dạng: 186_1766...) ======
  @Public()
  @Get('by-code/:code')
  async findByCode(@Param('code') code: string) {
    // code = "186_1766396065561"
    const realOrderId = Number(code.split('_')[0]);

    if (!Number.isInteger(realOrderId)) {
      throw new BadRequestException('Invalid order code');
    }

    const order = await this.ordersService.findOne(realOrderId);

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return withOrderAlias(order);
  }

  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('order.update')
  @Patch(':id/status')
  async updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateOrderStatusDto,
    @Req() req: Request,
  ) {
    return withOrderAlias(
      await this.ordersService.updateStatus(id, body.status, body.adminId, req),
    );
  }

  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number): Promise<{ message: string }> {
    await this.ordersService.remove(id);
    return { message: 'Order deleted successfully' };
  }

  @Public()
  @Get(':id/status')
  async getStatus(@Param('id', ParseIntPipe) id: number) {
    const vending = await this.vending.byId(id);
    if (vending) return { id, orderId: id, paymentStatus: vending.payment_status };
    const order = await this.ordersService.findOne(id);

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return {
      id: order.id,
      orderId: order.id,
      paymentStatus: order.paymentStatus,
    };
  }
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('order.update')
  @Post('confirm/:id')
  async confirmOrder(@Param('id', ParseIntPipe) id: number, @Body() body: ConfirmOrderDto) {
    return this.ordersService.confirmOrder(id, body.items);
  }
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('order.update')
  @Get('batches/:variantId')
  getBatches(@Param('variantId', ParseIntPipe) variantId: number) {
    return this.ordersService.getAvailableBatches(variantId);
  }
}

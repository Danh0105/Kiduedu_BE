import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { OptionalJwtAuthGuard, checkoutCustomerId } from 'src/auth/optional-jwt-auth.guard';
import type { CheckoutPrincipal } from 'src/auth/optional-jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { CustomerProductsService, clampLimit } from './customer-products.service';
import { RecordViewDto, ViewedProductsQueryDto } from './dto/viewed-products.dto';

type AuthedRequest = { user?: CheckoutPrincipal };

/** Sản phẩm khách đã xem (bảng customer_product). */
@Controller('viewed-products')
export class CustomerProductsController {
  constructor(private readonly service: CustomerProductsService) {}

  /** Storefront gọi khi mở trang chi tiết. Khách vãng lai / không phải khách → không ghi. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalJwtAuthGuard)
  record(@Body() body: RecordViewDto, @Req() req: AuthedRequest) {
    const userId = checkoutCustomerId(req.user);
    if (!userId) return { recorded: false };
    return this.service.recordView(Number(userId), body.productId);
  }

  /** Sản phẩm tài khoản khách đang đăng nhập đã xem, mới nhất trước. */
  @Get('me')
  @UseGuards(JwtAuthGuard)
  mine(@Query() query: ViewedProductsQueryDto, @Req() req: AuthedRequest) {
    const userId = checkoutCustomerId(req.user);
    if (!userId) throw new ForbiddenException('Chỉ dành cho tài khoản khách hàng');
    return this.service.listForUser(Number(userId), clampLimit(query.limit));
  }

  /** Admin xem lịch sử xem của một khách (kể cả sản phẩm đã ẩn). */
  @Get('customers/:customerId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('user.read')
  ofCustomer(
    @Param('customerId', ParseIntPipe) customerId: number,
    @Query() query: ViewedProductsQueryDto,
  ) {
    return this.service.list(customerId, clampLimit(query.limit, 50), false);
  }
}

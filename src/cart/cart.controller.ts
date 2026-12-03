import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { AuthUser, actorId, isAdmin } from 'src/common/auth/ownership';
import { CartService } from './cart.service';

/** Giỏ hàng theo SKU (product_detail_id). Chỉ chủ giỏ (hoặc admin) được đọc/sửa. */
@Controller('cart')
@UseGuards(JwtAuthGuard)
export class CartController {
  constructor(private readonly cartService: CartService) {}

  private own(req: { user?: AuthUser }, userId: number) {
    if (actorId(req.user) !== userId && !isAdmin(req.user))
      throw new ForbiddenException('Không có quyền với giỏ hàng này');
  }

  @Get(':userId')
  getCart(@Param('userId', ParseIntPipe) userId: number, @Req() req) {
    this.own(req, userId);
    return this.cartService.getCartByUser(userId);
  }

  /** body: { productDetailId (hoặc variantId), quantity } */
  @Post(':userId/items')
  addItem(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() body: { productDetailId?: number; variantId?: number; quantity: number },
    @Req() req,
  ) {
    this.own(req, userId);
    return this.cartService.addItem(
      userId,
      Number(body?.productDetailId ?? body?.variantId),
      Number(body?.quantity ?? 1),
    );
  }

  @Put(':userId/items/:productDetailId')
  updateItem(
    @Param('userId', ParseIntPipe) userId: number,
    @Param('productDetailId', ParseIntPipe) productDetailId: number,
    @Body() body: { quantity: number },
    @Req() req,
  ) {
    this.own(req, userId);
    return this.cartService.updateItem(userId, productDetailId, Number(body?.quantity));
  }

  @Delete(':userId/clear')
  clearCart(@Param('userId', ParseIntPipe) userId: number, @Req() req) {
    this.own(req, userId);
    return this.cartService.clearCart(userId);
  }

  @Delete(':userId/items/:productDetailId')
  removeItem(
    @Param('userId', ParseIntPipe) userId: number,
    @Param('productDetailId', ParseIntPipe) productDetailId: number,
    @Req() req,
  ) {
    this.own(req, userId);
    return this.cartService.removeItem(userId, productDetailId);
  }
}

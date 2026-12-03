import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { PromotionItemInput, PromotionsService } from './promotions.service';

/**
 * Khuyến mãi (một bảng): type = ORDER | PRODUCT | PRODUCT_DETAIL | CATEGORY, ref_id = id đối tượng.
 * Công khai: home-promotions, apply-voucher. Còn lại cần quyền promotion.*.
 */
@Controller('promotions')
export class PromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  @Get('home-promotions')
  findPromotionProducts() {
    return this.promotionsService.findPromotionProducts();
  }

  /** Checkout: { code, orderTotal, items?: [{ variantId, quantity, pricePerUnit }] } → voucher + discountAmount. */
  @Post('apply-voucher')
  validateVoucher(
    @Body() body: { code: string; orderTotal: number; items?: PromotionItemInput[] },
  ) {
    if (!body?.code) throw new BadRequestException('Thiếu mã voucher');
    if (body.orderTotal == null && !body.items?.length)
      throw new BadRequestException('Thiếu tổng tiền đơn hàng');
    return this.promotionsService.applyVoucher(
      String(body.code),
      Number(body.orderTotal ?? 0),
      Array.isArray(body.items) ? body.items : undefined,
    );
  }

  @Get()
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('promotion.read')
  findAll(@Query('isActive') isActive?: string) {
    return this.promotionsService.findAll(isActive !== undefined ? isActive === 'true' : undefined);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('promotion.read')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.promotionsService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('promotion.create')
  create(@Body() body: Record<string, any>) {
    return this.promotionsService.create(body);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('promotion.update')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, any>) {
    return this.promotionsService.update(id, body);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('promotion.delete')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.promotionsService.remove(id);
  }
}

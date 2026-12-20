import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permissions.decorator';
import { ListVariantsQuery } from 'src/product-variant/dto/list-variant-query.dto';
import type { AuthRequest } from 'src/common/auth/auth-request';
import { ProductDetailsService } from './product-details.service';
import { CommonAttributesDto, DetailInputDto, GenerateDetailsDto } from './dto/detail-input.dto';

/**
 * Product detail (SKU) của một sản phẩm. Route cũ /variants giữ cho FE hiện tại; /details là tên mới.
 * Đọc: công khai. Ghi: cần quyền product.update và là admin hoặc người tạo sản phẩm.
 */
@Controller(['products/:productId/variants', 'products/:productId/details'])
export class ProductDetailsController {
  constructor(private readonly service: ProductDetailsService) {}

  @Get()
  list(@Param('productId', ParseIntPipe) productId: number, @Query() q: ListVariantsQuery) {
    return this.service.list(productId, q);
  }

  /** Lịch sử giá vốn (price_type = 'cost'); không công khai. */
  @Get(':detailId/cost-prices')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.update')
  costPrices(
    @Param('productId', ParseIntPipe) productId: number,
    @Param('detailId', ParseIntPipe) detailId: number,
  ) {
    return this.service.costPrices(productId, detailId);
  }

  @Get(':detailId')
  findOne(
    @Param('productId', ParseIntPipe) productId: number,
    @Param('detailId', ParseIntPipe) detailId: number,
  ) {
    return this.service.findOne(productId, detailId);
  }

  @Post()
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.update')
  create(
    @Param('productId', ParseIntPipe) productId: number,
    @Body() body: DetailInputDto,
    @Req() req: AuthRequest,
  ) {
    return this.service.createOne(productId, body, req.user);
  }

  /** Sinh các tổ hợp còn thiếu: body { axes: { color: [1,2], size: [5,6,7] } } (key = code hoặc attributeId). */
  @Post('generate')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.update')
  generate(
    @Param('productId', ParseIntPipe) productId: number,
    @Body() body: GenerateDetailsDto,
    @Req() req: AuthRequest,
  ) {
    return this.service.generate(productId, body.axes, req.user);
  }

  /** Áp dụng thuộc tính không phải trục cho mọi SKU: body { attributes: [{ code, value }] }. */
  @Put('common-attributes')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.update')
  applyCommon(
    @Param('productId', ParseIntPipe) productId: number,
    @Body() body: CommonAttributesDto,
    @Req() req: AuthRequest,
  ) {
    return this.service.applyCommonAttributes(productId, body.attributes ?? [], req.user);
  }

  @Patch(':detailId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.update')
  update(
    @Param('productId', ParseIntPipe) productId: number,
    @Param('detailId', ParseIntPipe) detailId: number,
    @Body() body: DetailInputDto,
    @Req() req: AuthRequest,
  ) {
    return this.service.updateOne(productId, detailId, body, req.user);
  }

  @Delete(':detailId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @Permissions('product.update')
  remove(
    @Param('productId', ParseIntPipe) productId: number,
    @Param('detailId', ParseIntPipe) detailId: number,
    @Req() req: AuthRequest,
  ) {
    return this.service.remove(productId, detailId, req.user);
  }
}

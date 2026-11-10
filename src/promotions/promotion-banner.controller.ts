import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { PromotionBannerService } from './promotion-banner.service';
import { CreatePromotionBannerDto } from './dto/create-promotion-banner.dto';
import { UpdatePromotionBannerDto } from './dto/update-promotion-banner.dto';
@Controller('promotion-banners')
export class PromotionBannerController {
  constructor(private readonly service: PromotionBannerService) {}
  @Post() create(@Body() dto: CreatePromotionBannerDto) {
    return this.service.create(dto);
  }
  @Get('promotion/:promotionId') list(@Param('promotionId', ParseIntPipe) id: number) {
    return this.service.getByPromotion(id);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }
  @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePromotionBannerDto,
  ) {
    return this.service.update(id, dto);
  }
  @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }
}

import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from 'src/products/entities/product.entity';
import { CategoryAttribute } from 'src/products/entities/category-attribute.entity';
import { ProductUnit } from 'src/product-units/product-unit.entity';
import { UploadService } from 'src/upload/upload.service';
import { ProductDetail } from './entities/product-detail.entity';
import { ProductDetailPrice } from './entities/product-detail-price.entity';
import { ProductDetailAttributeValue } from './entities/product-detail-attribute-value.entity';
import { ProductDetailsController } from './product-details.controller';
import { ProductDetailsService } from './product-details.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProductDetail,
      ProductDetailPrice,
      ProductDetailAttributeValue,
      Product,
      CategoryAttribute,
      ProductUnit,
    ]),
  ],
  controllers: [ProductDetailsController],
  providers: [ProductDetailsService, UploadService],
  exports: [TypeOrmModule, ProductDetailsService],
})
export class ProductDetailsModule {}

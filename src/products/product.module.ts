// product.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from './entities/product.entity';
import { Category } from '../categories/entities/category.entity';
import { UploadService } from 'src/upload/upload.service';
import { AdminActivityModule } from 'src/admin/admin-activity.module';
import { CacheModule } from '@nestjs/cache-manager';
import { ProductImage } from 'src/product-image/product-image.entity';
import { ProductController } from './product.controller';
import { ProductService } from './product.service';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
import { ProductVariantModule } from 'src/product-variant/product-variant.module';


@Module({
  imports: [
    CacheModule.register(),
    TypeOrmModule.forFeature([
      Product,
      Category,
      ProductImage,
      ProductVariant
    ]),
    AdminActivityModule,
    ProductVariantModule
  ],
  controllers: [
    ProductController,
  ],
  providers: [
    ProductService,
    UploadService,
  ],
  exports: [
    ProductService
  ],
})
export class ProductModule { }

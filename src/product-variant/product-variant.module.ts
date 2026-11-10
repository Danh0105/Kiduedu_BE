import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ProductVariant } from './entities/product-variant.entity';
import { Product } from 'src/products/entities/product.entity';
import { ProductVariantPrice } from 'src/product-variant-price/entities/product-variant-price.entity';
import { ProductVariantInventory } from 'src/inventory/entities/product-variant-inventory.entity';
import { InventoryReceiptItem } from 'src/inventory-receipt/entities/inventory-receipt-item.entity';
import { OrderItem } from 'src/orders/entities/order-item.entity';
import { ProductVariantsController } from './product-variants.controller';
import { ProductVariantsService } from './product-variants.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProductVariant,
      Product,
      ProductVariantPrice,
      ProductVariantInventory,
      InventoryReceiptItem,
      OrderItem,
    ]),
  ],
  controllers: [ProductVariantsController],
  providers: [ProductVariantsService],
  exports: [TypeOrmModule, ProductVariantsService],
})
export class ProductVariantModule {}

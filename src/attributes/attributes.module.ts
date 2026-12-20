import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Attribute } from 'src/products/entities/attribute.entity';
import { AttributeOption } from 'src/products/entities/attribute-option.entity';
import { ProductDetailAttributeValue } from 'src/product-details/entities/product-detail-attribute-value.entity';
import { AttributesController } from './attributes.controller';
import { AttributesService } from './attributes.service';

@Module({
  imports: [TypeOrmModule.forFeature([Attribute, AttributeOption, ProductDetailAttributeValue])],
  controllers: [AttributesController],
  providers: [AttributesService],
  exports: [AttributesService],
})
export class AttributesModule {}

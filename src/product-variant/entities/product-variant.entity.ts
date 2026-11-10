import type { Relation } from 'typeorm';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ProductVariantInventory } from 'src/inventory/entities/product-variant-inventory.entity';
import { ProductVariantPrice } from 'src/product-variant-price/entities/product-variant-price.entity';
import { ProductVariantRentalPrice } from 'src/products/entities/product-variant-rental-price.entity';
import { ProductVariantRental } from 'src/products/entities/product-variant-rental.entity';
import { Product } from 'src/products/entities/product.entity';
import { OrderItem } from 'src/orders/entities/order-item.entity';
import { InventoryReceiptItem } from 'src/inventory-receipt/entities/inventory-receipt-item.entity';

export type SpecItem = {
  key: string;
  label: string;
  value: string;
  unit?: string | null;
  type?: 'text' | 'number' | 'boolean';
  group?: string | null;
  note?: string | null;
  order?: number;
};

@Entity('product_variants')
export class ProductVariant {
  @PrimaryGeneratedColumn({ name: 'variant_id' })
  variantId: number;

  @Index()
  @Column({ name: 'product_id', type: 'int' })
  productId: number;

  @Column({ name: 'variant_name', length: 255 })
  variantName: string;

  // unique khi NOT NULL (partial unique index)
  @Index('uq_product_variants_sku_not_null', { unique: true, where: 'sku IS NOT NULL' })
  @Column({ length: 50, nullable: true })
  sku?: string;

  @Column('varchar', { length: 100, nullable: true })
  barcode?: string | null;

  @Column({ default: 1 })
  status: number;

  @Column({ name: 'specs', type: 'jsonb', nullable: false, default: () => `'{}'::jsonb` })
  specs: Record<string, any>;

  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;

  @OneToMany(() => ProductVariantInventory, (inventory) => inventory.variant)
  inventory: Relation<ProductVariantInventory[]>;

  @OneToMany(() => ProductVariantPrice, (price) => price.variant, {
    cascade: true,
    onDelete: 'CASCADE',
  })
  prices: Relation<ProductVariantPrice[]>;

  @OneToMany(() => ProductVariantRentalPrice, (rp) => rp.variant, { cascade: true })
  rentalPrices: Relation<ProductVariantRentalPrice[]>;

  @OneToMany(() => ProductVariantRental, (r) => r.variant, { cascade: true })
  rentals: Relation<ProductVariantRental[]>;

  @ManyToOne(() => Product, (product) => product.variants, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product: Relation<Product>;

  @Column({ name: 'image_url', type: 'text', nullable: true })
  imageUrl?: string | null;

  // ✅ Quan trọng: inverse side tới OrderItem.variant
  @OneToMany(() => OrderItem, (item) => item.variant)
  orderItems: Relation<OrderItem[]>;

  @OneToMany(() => InventoryReceiptItem, (item) => item.variant)
  receiptItems: Relation<InventoryReceiptItem[]>;
}

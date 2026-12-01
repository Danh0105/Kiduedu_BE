import type { Relation } from 'typeorm';
import {
  AfterLoad,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Product } from 'src/products/entities/product.entity';
import { ProductUnit } from 'src/product-units/product-unit.entity';
import { ProductVariantInventory } from 'src/inventory/entities/product-variant-inventory.entity';
import { OrderItem } from 'src/orders/entities/order-item.entity';
import { InventoryReceiptItem } from 'src/inventory-receipt/entities/inventory-receipt-item.entity';
import { ProductDetailPrice } from './product-detail-price.entity';
import { ProductDetailAttributeValue } from './product-detail-attribute-value.entity';

/** Kiểu theo dõi tồn — khớp TRACKING_TYPES của Inventory Platform. */
export const TRACKING_TYPES = ['QUANTITY', 'BATCH', 'SERIAL', 'BATCH_SERIAL'] as const;
export type TrackingType = (typeof TRACKING_TYPES)[number];
/** Chiến lược xuất — khớp ALLOCATION_STRATEGIES của Inventory Platform. */
export const ALLOCATION_STRATEGIES = ['FIFO', 'FEFO', 'MANUAL'] as const;
export type AllocationStrategy = (typeof ALLOCATION_STRATEGIES)[number];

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

/**
 * Product detail = 1 SKU bán được của một sản phẩm (trước đây: product_variants).
 * Đơn vị tồn kho của mọi nghiệp vụ kho; 1 product detail = 1 item trên Inventory Platform.
 */
@Entity('product_details')
export class ProductDetail {
  @PrimaryGeneratedColumn({ name: 'product_detail_id' })
  productDetailId: number;

  @Index()
  @Column({ name: 'product_id', type: 'int' })
  productId: number;

  @Column({ name: 'name', length: 255 })
  name: string;

  @Index('uq_product_details_sku_not_null', { unique: true, where: 'sku IS NOT NULL' })
  @Column({ type: 'varchar', length: 50, nullable: true })
  sku?: string | null;

  @Column('varchar', { length: 100, nullable: true })
  barcode?: string | null;

  /** 1 = đang bán, 0 = ẩn / nháp. */
  @Column({ default: 1 })
  status: number;

  /** Thông số mô tả dạng JSON cũ (giữ cho FE cũ); thuộc tính chuẩn nằm ở EAV attributeValues. */
  @Column({ name: 'specs', type: 'jsonb', nullable: false, default: () => `'{}'::jsonb` })
  specs: Record<string, any>;

  @Column({ name: 'image_url', type: 'text', nullable: true })
  imageUrl?: string | null;

  // ---------------- cài đặt kho (đồng bộ sang item Inventory Platform) ----------------
  @Column({ name: 'unit_id', type: 'int', nullable: true })
  unitId: number | null;

  @ManyToOne(() => ProductUnit, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'unit_id' })
  unit?: Relation<ProductUnit | null>;

  @Column({ name: 'tracking_type', type: 'varchar', length: 16, default: 'BATCH' })
  trackingType: TrackingType;

  @Column({ name: 'allocation_strategy', type: 'varchar', length: 8, default: 'FIFO' })
  allocationStrategy: AllocationStrategy;

  @Column({ name: 'require_expiry', type: 'boolean', default: false })
  requireExpiry: boolean;

  @Column({ name: 'low_stock_threshold', type: 'int', nullable: true })
  lowStockThreshold: number | null;

  @Column({ name: 'created_by', type: 'int', nullable: true })
  createdBy: number | null;

  /** Xoá mềm: SKU đã có đơn/chứng từ thì không xoá cứng. */
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;

  @ManyToOne(() => Product, (product) => product.variants, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product: Relation<Product>;

  @OneToMany(() => ProductDetailPrice, (price) => price.productDetail, {
    cascade: true,
    onDelete: 'CASCADE',
  })
  prices: Relation<ProductDetailPrice[]>;

  @OneToMany(() => ProductDetailAttributeValue, (v) => v.productDetail)
  attributeValues?: Relation<ProductDetailAttributeValue[]>;

  @OneToMany(() => ProductVariantInventory, (inventory) => inventory.variant)
  inventory: Relation<ProductVariantInventory[]>;

  @OneToMany(() => OrderItem, (item) => item.variant)
  orderItems: Relation<OrderItem[]>;

  @OneToMany(() => InventoryReceiptItem, (item) => item.variant)
  receiptItems: Relation<InventoryReceiptItem[]>;

  /** Alias cho FE cũ (trước đây gọi là variant). Không phải cột DB. */
  variantId?: number;
  variantName?: string;

  @AfterLoad()
  protected setLegacyAliases() {
    this.variantId = this.productDetailId;
    this.variantName = this.name;
  }
}

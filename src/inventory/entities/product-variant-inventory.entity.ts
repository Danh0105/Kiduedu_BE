import type { Relation } from 'typeorm';
import { Entity, PrimaryColumn, Column, ManyToOne, JoinColumn, UpdateDateColumn } from 'typeorm';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
import { Warehouse } from 'src/warehouse/warehouse.entity';
@Entity('product_variant_inventory')
export class ProductVariantInventory {
  @PrimaryColumn({ name: 'variant_id', type: 'int' }) variantId: number;
  @PrimaryColumn({ name: 'warehouse_id', type: 'int' }) warehouseId: number;
  @Column({ name: 'stock_quantity', type: 'int', default: 0 }) stockQuantity: number;
  @Column({ name: 'safety_stock', type: 'int', default: 0 }) safetyStock: number;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;
  @ManyToOne(() => ProductVariant, (v) => v.inventory, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'variant_id' })
  variant: Relation<ProductVariant>;
  @ManyToOne(() => Warehouse, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'warehouse_id' })
  warehouse: Relation<Warehouse>;
}

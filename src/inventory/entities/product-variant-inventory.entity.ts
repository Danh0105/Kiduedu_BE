import type { Relation } from 'typeorm';
import { Entity, PrimaryColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
import { Warehouse } from 'src/warehouse/warehouse.entity';
import { AuditEntity } from 'src/common/entities/base.entity';
/** Tồn theo (product detail, kho). Khi INVENTORY_PROVIDER=platform đây là bản chép (read-model) từ Platform. */
@Entity('product_detail_inventory')
export class ProductVariantInventory extends AuditEntity {
  @PrimaryColumn({ name: 'product_detail_id', type: 'int' }) variantId: number;
  @PrimaryColumn({ name: 'warehouse_id', type: 'int' }) warehouseId: number;
  @Column({ name: 'stock_quantity', type: 'int', default: 0 }) stockQuantity: number;
  @Column({ name: 'safety_stock', type: 'int', default: 0 }) safetyStock: number;
  @ManyToOne(() => ProductVariant, (v) => v.inventory, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'product_detail_id' })
  variant: Relation<ProductVariant>;
  @ManyToOne(() => Warehouse, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'warehouse_id' })
  warehouse: Relation<Warehouse>;
}

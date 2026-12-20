import type { Relation } from 'typeorm';
import { Entity, Column, PrimaryColumn, ManyToOne, JoinColumn } from 'typeorm';

import { Warehouse } from '../warehouse/warehouse.entity';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('inventory_daily_snapshot')
export class InventoryDailySnapshot extends AuditEntity {
  /** Cột date: driver pg trả về chuỗi 'YYYY-MM-DD'. */
  @PrimaryColumn({ name: 'snapshot_date', type: 'date' })
  snapshotDate: string;

  @PrimaryColumn({ name: 'warehouse_id' })
  warehouseId: number;

  @PrimaryColumn({ name: 'product_detail_id' })
  variantId: number;

  @ManyToOne(() => Warehouse)
  @JoinColumn({ name: 'warehouse_id' })
  warehouse: Relation<Warehouse>;

  @ManyToOne(() => ProductVariant)
  @JoinColumn({ name: 'product_detail_id' })
  variant: Relation<ProductVariant>;

  @Column({ name: 'opening_stock', default: 0 })
  openingStock: number;

  @Column({ name: 'import_qty', default: 0 })
  importQty: number;

  @Column({ name: 'export_qty', default: 0 })
  exportQty: number;

  @Column({ name: 'closing_stock', default: 0 })
  closingStock: number;
}

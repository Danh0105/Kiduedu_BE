import {
    Entity,
    Column,
    PrimaryColumn,
    CreateDateColumn,
    ManyToOne,
    JoinColumn,
} from 'typeorm';

import { Warehouse } from '../warehouse/warehouse.entity';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';

@Entity('inventory_daily_snapshot')
export class InventoryDailySnapshot {

    @PrimaryColumn({ name: 'snapshot_date', type: 'date' })
    snapshotDate: Date;

    @PrimaryColumn({ name: 'warehouse_id' })
    warehouseId: number;

    @PrimaryColumn({ name: 'variant_id' })
    variantId: number;

    @ManyToOne(() => Warehouse)
    @JoinColumn({ name: 'warehouse_id' })
    warehouse: Warehouse;

    @ManyToOne(() => ProductVariant)
    @JoinColumn({ name: 'variant_id' })
    variant: ProductVariant;

    @Column({ name: 'opening_stock', default: 0 })
    openingStock: number;

    @Column({ name: 'import_qty', default: 0 })
    importQty: number;

    @Column({ name: 'export_qty', default: 0 })
    exportQty: number;

    @Column({ name: 'closing_stock', default: 0 })
    closingStock: number;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;
}
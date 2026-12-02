import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { InventoryTransfer } from './inventory-transfer.entity';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
import { AuditEntity } from 'src/common/entities/base.entity';
@Entity('inventory_transfer_items')
export class InventoryTransferItem extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'item_id' }) itemId: number;
  @Column({ name: 'transfer_id' }) transferId: number;
  @Column({ name: 'product_detail_id' }) variantId: number;
  @Column({ type: 'int' }) quantity: number;
  @ManyToOne(() => InventoryTransfer, (d) => d.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'transfer_id' })
  transfer: Relation<InventoryTransfer>;
  @ManyToOne(() => ProductVariant)
  @JoinColumn({ name: 'product_detail_id' })
  variant: Relation<ProductVariant>;
}

import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { InventoryIssue } from './inventory-issue.entity';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
export enum InventoryIssueItemStatus {
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

@Entity('inventory_issue_items')
export class InventoryIssueItem {
  @PrimaryGeneratedColumn({ name: 'item_id' }) itemId: number;
  @Column({ name: 'issue_id' }) issueId: number;
  @Column({ name: 'variant_id' }) variantId: number;
  @Column({ name: 'item_name', type: 'varchar', length: 255 }) itemName: string;
  @Column({ name: 'sku_code', type: 'varchar', length: 100, nullable: true }) skuCode?:
    string | null;
  @Column({ name: 'unit_id', type: 'bigint', nullable: true }) unitId?: string | null;
  @Column({ name: 'unit_name', type: 'varchar', length: 100, nullable: true }) unitName?:
    string | null;
  @Column({ type: 'int' }) quantity: number;
  @Column({ name: 'quantity_remaining', type: 'int' }) quantityRemaining: number;
  @ManyToOne(() => InventoryIssue, (d) => d.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'issue_id' })
  issue: Relation<InventoryIssue>;
  @ManyToOne(() => ProductVariant)
  @JoinColumn({ name: 'variant_id' })
  variant: Relation<ProductVariant>;
}

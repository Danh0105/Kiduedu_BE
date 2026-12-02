import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { InventoryIssue } from './inventory-issue.entity';
import { ProductVariant } from 'src/product-variant/entities/product-variant.entity';
import { AuditEntity } from 'src/common/entities/base.entity';
export enum InventoryIssueItemStatus {
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

@Entity('inventory_issue_items')
export class InventoryIssueItem extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'item_id', type: 'bigint' }) itemId: number;
  @Column({ name: 'issue_id', type: 'bigint' }) issueId: number;
  @Column({ name: 'product_detail_id' }) variantId: number;
  @Column({ type: 'int' }) quantity: number;
  @ManyToOne(() => InventoryIssue, (d) => d.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'issue_id' })
  issue: Relation<InventoryIssue>;
  @ManyToOne(() => ProductVariant)
  @JoinColumn({ name: 'product_detail_id' })
  variant: Relation<ProductVariant>;
}

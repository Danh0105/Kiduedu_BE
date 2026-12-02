import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, OneToMany, ManyToOne, JoinColumn } from 'typeorm';
import { Warehouse } from '../../warehouse/warehouse.entity';
import { InventoryIssueItem } from './inventory-issue-item.entity';
import { AuditEntity } from 'src/common/entities/base.entity';
@Entity('inventory_issues')
export class InventoryIssue extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'issue_id', type: 'bigint' }) issueId: number;
  @Column({ name: 'issue_code', unique: true }) issueCode: string;
  @Column({ name: 'issue_date', type: 'timestamptz' }) issueDate: Date;
  @Column({ type: 'text', nullable: true }) note?: string;
  @Column({ name: 'warehouse_id' }) warehouseId: number;
  @ManyToOne(() => Warehouse) @JoinColumn({ name: 'warehouse_id' }) warehouse: Relation<Warehouse>;
  @OneToMany(() => InventoryIssueItem, (i) => i.issue) items: Relation<InventoryIssueItem[]>;
}

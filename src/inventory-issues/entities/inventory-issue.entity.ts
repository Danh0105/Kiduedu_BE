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
  /** ISSUE | DISPOSAL | SUPPLIER_RETURN */
  @Column({ name: 'reason_code', type: 'varchar', length: 32, nullable: true }) reasonCode?:
    string | null;
  @Column({ name: 'reference_type', type: 'varchar', length: 32, nullable: true }) referenceType?:
    string | null;
  @Column({ name: 'reference_no', type: 'varchar', length: 100, nullable: true }) referenceNo?:
    string | null;
  @Column({ name: 'warehouse_id' }) warehouseId: number;
  @ManyToOne(() => Warehouse) @JoinColumn({ name: 'warehouse_id' }) warehouse: Relation<Warehouse>;
  @OneToMany(() => InventoryIssueItem, (i) => i.issue) items: Relation<InventoryIssueItem[]>;
}

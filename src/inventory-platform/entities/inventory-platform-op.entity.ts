import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type PlatformOpStatus = 'PENDING' | 'POSTED' | 'REJECTED' | 'NEEDS_ATTENTION';
export type PlatformOpKind =
  | 'receipt'
  | 'issue'
  | 'transfer'
  | 'order_ship'
  | 'order_return'
  | 'warehouse'
  | 'item'
  | 'opening';

@Entity('inventory_platform_ops')
export class InventoryPlatformOp {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'op_key', type: 'varchar', length: 255, unique: true })
  opKey: string;

  @Column({ type: 'varchar', length: 32 })
  kind: PlatformOpKind;

  @Column({ name: 'local_ref', type: 'varchar', length: 64 })
  localRef: string;

  @Column({ type: 'varchar', length: 8 })
  method: string;

  @Column({ type: 'varchar', length: 255 })
  path: string;

  @Column({ type: 'jsonb' })
  payload: Record<string, unknown>;

  @Column({ name: 'payload_hash', type: 'varchar', length: 64 })
  payloadHash: string;

  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` })
  context: Record<string, unknown>;

  @Column({ type: 'varchar', length: 20, default: 'PENDING' })
  status: PlatformOpStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError: string | null;

  @Column({ name: 'lease_until', type: 'timestamptz', nullable: true })
  leaseUntil: Date | null;

  @Column({ name: 'platform_document_id', type: 'varchar', length: 64, nullable: true })
  platformDocumentId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  result: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

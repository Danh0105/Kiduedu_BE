import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type PlatformLinkKind = 'warehouse' | 'variant' | 'batch' | 'slot';

@Entity('inventory_platform_links')
export class InventoryPlatformLink {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ type: 'varchar', length: 16 })
  kind: PlatformLinkKind;

  @Column({ name: 'local_id', type: 'bigint', default: 0 })
  localId: string;

  @Column({ name: 'platform_id', type: 'varchar', length: 128 })
  platformId: string;

  @Column({ name: 'unit_cost', type: 'numeric', precision: 18, scale: 2, nullable: true })
  unitCost: string | null;

  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` })
  meta: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

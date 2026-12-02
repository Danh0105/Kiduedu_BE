// admin-activity-log.entity.ts
import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('admin_activity_logs')
export class AdminActivityLog extends AuditEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: number;

  @Column({ name: 'admin_id', type: 'bigint' })
  adminId: number;

  @Column()
  action: string;

  @Column()
  module: string;

  @Column({ name: 'target_id', type: 'bigint', nullable: true })
  targetId?: number;

  @Column({ type: 'text', nullable: true })
  description?: string;

  @Column({ name: 'ip_address', nullable: true })
  ipAddress?: string;

  @Column({ name: 'user_agent', type: 'text', nullable: true })
  userAgent?: string;
}

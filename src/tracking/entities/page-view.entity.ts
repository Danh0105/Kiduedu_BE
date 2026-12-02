import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';
@Entity('page_views')
export class PageView extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'id' }) id: number;
  @Column({ name: 'user_id', type: 'int', nullable: true }) userId: number | null;
  @Column({ name: 'session_id', type: 'text', nullable: true }) sessionId: string | null;
  @Column({ type: 'text' }) path: string;
  @Column({ type: 'text', nullable: true }) ip: string;
  @Column({ name: 'user_agent', type: 'text', nullable: true }) userAgent: string;
}

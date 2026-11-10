import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';
@Entity('page_views')
export class PageView {
  @PrimaryGeneratedColumn({ name: 'id' }) id: number;
  @Column({ name: 'user_id', type: 'int', nullable: true }) userId: number | null;
  @Column({ name: 'session_id', type: 'text', nullable: true }) sessionId: string | null;
  @Column({ type: 'text' }) path: string;
  @Column({ type: 'text', nullable: true }) ip: string;
  @Column({ name: 'user_agent', type: 'text', nullable: true }) userAgent: string;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
}

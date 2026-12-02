import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('paymentpolicy')
export class PaymentPolicy extends AuditEntity {
  // Lưu BIGINT dưới dạng string để an toàn trong JS
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  description?: string | null;
}

import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('participants')
export class Participant extends AuditEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'full_name', length: 100 })
  fullName: string;

  @Column({ length: 150, unique: true, nullable: true })
  email: string;

  @Column({ name: 'qr_code', length: 255, unique: true, nullable: true })
  qrCode: string;

  @Column({ name: 'is_checked_in', default: false })
  isCheckedIn: boolean;

  @Column({ name: 'checked_in_at', type: 'timestamp', nullable: true })
  checkedInAt: Date;

  @Column({ name: 'is_winner', default: false })
  isWinner: boolean;

  @Column({ type: 'varchar', length: 200, nullable: true })
  position: string | null;

  @Column({
    name: 'guest_type',
    type: 'varchar',
    nullable: true,
  })
  guestType: string | null;

  @Column({ nullable: true })
  avatar: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  department: string | null;
}

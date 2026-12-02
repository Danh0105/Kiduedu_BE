import type { Relation } from 'typeorm';
import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';
import { User } from 'src/users/entities/user.entity';

@Entity('customer_address')
@Index('customer_address_user_id_idx', ['userId'])
@Index('customer_address_default_user_id_idx', ['userId'], { unique: true, where: 'is_default' })
export class CustomerAddress extends AuditEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ type: 'varchar', length: 50, nullable: true })
  label: string | null;

  @Column({ name: 'full_name', length: 100 })
  fullName: string;

  @Column({ name: 'phone_number', length: 20 })
  phoneNumber: string;

  @Column({ length: 255 })
  street: string;

  @Column({ length: 100 })
  ward: string;

  @Column({ length: 100 })
  district: string;

  @Column({ length: 100 })
  city: string;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault: boolean;
}

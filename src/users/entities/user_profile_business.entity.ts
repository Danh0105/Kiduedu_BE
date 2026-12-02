import type { Relation } from 'typeorm';
import { Entity, PrimaryColumn, Column, OneToOne, JoinColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('user_profile_business')
export class UserProfileBusiness extends AuditEntity {
  @PrimaryColumn()
  user_id: number;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ length: 255 })
  company_name: string;

  @Column({ length: 20 })
  tax_id: string;

  @Column({ length: 100 })
  email: string;
}

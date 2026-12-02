import type { Relation } from 'typeorm';
import { Entity, PrimaryColumn, Column, OneToOne, JoinColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('user_profile_individual')
export class UserProfileIndividual extends AuditEntity {
  @PrimaryColumn()
  user_id: number;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ length: 50 })
  full_name: string;

  @Column({ type: 'date', nullable: true })
  date_of_birth: Date;
}

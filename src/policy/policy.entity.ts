import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('policies')
export class Policy extends AuditEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  title: string;

  @Column({ nullable: true })
  description: string;

  @Column()
  slug: string;
}

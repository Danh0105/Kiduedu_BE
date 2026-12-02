import { Entity, PrimaryGeneratedColumn, Column, Unique } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('system_settings')
@Unique(['key'])
export class Setting extends AuditEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 255 })
  key: string;

  @Column({ type: 'text' })
  value: string;
}

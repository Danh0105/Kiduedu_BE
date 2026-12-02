import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('prizes')
export class Prize extends AuditEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 100 })
  name: string;

  @Column({ type: 'int' })
  quantity: number;

  // Tỷ lệ trúng (VD: 0.1 = 10%)
  @Column({ type: 'float' })
  probability: number;
}

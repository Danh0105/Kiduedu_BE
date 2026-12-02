import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('banners')
export class Banner extends AuditEntity {
  @Column({ type: 'text', nullable: true })
  content: string;

  @Column({ name: 'link', type: 'varchar', nullable: true })
  linkUrl: string;
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'text', name: 'image_url' })
  imageUrl: string;

  @Column({ default: true, name: 'is_active' })
  isActive: boolean;
}

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('banners')
export class Banner {
  @Column({ type: 'text', nullable: true })
  content: string;

  @Column({ name: 'link_url', type: 'text', nullable: true })
  linkUrl: string;
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'text', name: 'image_url' })
  imageUrl: string;

  @Column({ default: true, name: 'is_active' })
  isActive: boolean;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}

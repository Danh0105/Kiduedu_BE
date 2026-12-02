import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { Promotion } from './promotion.entity';
import { AuditEntity } from 'src/common/entities/base.entity';
@Entity('promotion_banners')
export class PromotionBanner extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'banner_id' }) bannerId: number;
  @Column({ name: 'promotion_id' }) promotionId: number;
  @Column({ name: 'image_url', type: 'text' }) imageUrl: string;
  @ManyToOne(() => Promotion, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'promotion_id' })
  promotion: Relation<Promotion>;
}

import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from 'src/common/entities/base.entity';

export const IMAGE_STATUSES = ['USE', 'DELETE'] as const;
export type ImageStatus = (typeof IMAGE_STATUSES)[number];

/**
 * Bảng ảnh dùng chung toàn hệ thống: (ref_table, ref_id) = bản ghi sở hữu ảnh, vd ('products', product_id).
 * status: USE = đang dùng, DELETE = đã xoá (xoá mềm, không xoá dòng). Thứ tự hiển thị theo id.
 * Ảnh đại diện (nếu cần) nằm ở cột của chính bảng sở hữu, vd products.image.
 */
@Entity('images')
@Index(['refTable', 'refId'])
export class Image extends AppBaseEntity {
  @Column({ name: 'url', type: 'text' })
  url: string;

  @Column({ name: 'ref_table', type: 'varchar', length: 64 })
  refTable: string;

  @Column({ name: 'ref_id', type: 'int' })
  refId: number;

  @Column({ name: 'status', type: 'varchar', length: 16, default: 'USE' })
  status: ImageStatus;
}

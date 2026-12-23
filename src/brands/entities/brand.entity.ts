import { Column, Entity } from 'typeorm';
import { AppBaseEntity } from 'src/common/entities/base.entity';

/** Thương hiệu sản phẩm (products.brand_id), dùng cho bộ lọc cửa hàng. */
@Entity({ name: 'brands' })
export class Brand extends AppBaseEntity {
  /** Không trùng, không phân biệt hoa thường (index brands_name_lower_key). */
  @Column({ name: 'name', type: 'varchar', length: 100 })
  name: string;

  /** 1 = hiện, 0 = ẩn khỏi bộ lọc. */
  @Column({ name: 'status', type: 'smallint', default: 1 })
  status: number;
}

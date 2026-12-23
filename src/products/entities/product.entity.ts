import type { Relation } from 'typeorm';
import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  RelationId,
} from 'typeorm';
import { Category } from '../../categories/entities/category.entity';
import { Brand } from '../../brands/entities/brand.entity';
import type { ImageView } from 'src/images/images';
import type { TagView } from 'src/tags/product-tags';
import { ProductVariant } from './product-variant.entity';
import { User } from 'src/users/entities/user.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity({ name: 'products' })
export class Product extends AuditEntity {
  @Column({ type: 'varchar', length: 255, nullable: true, unique: true })
  slug: string;

  /** 🔑 Khóa chính */
  @PrimaryGeneratedColumn({ name: 'product_id' })
  productId: number;

  /** 🏷️ Tên sản phẩm */
  @Column({ name: 'product_name', type: 'varchar', length: 255 })
  productName: string;

  /** ✏️ Mô tả ngắn */
  @Column({ name: 'short_description', type: 'text', nullable: true })
  shortDescription?: string | null;

  /** 📄 Mô tả chi tiết */
  @Column({ name: 'long_description', type: 'text', nullable: true })
  longDescription?: string | null;

  /** Flags used by the storefront: 1 = new, 2 = featured, 4 = visible. */
  @Column({ name: 'status', type: 'int', default: 1 })
  status: number;

  /** 🌍 Xuất xứ */
  @Column({ name: 'origin', type: 'text', nullable: true })
  origin?: string | null;

  /** 📘 HDSD: object JSONB { pdf?: string; video?: string; steps?: string[] } */
  @Column({ name: 'user_manual', type: 'jsonb', nullable: true })
  userManual?: { pdf?: string; video?: string; steps?: string[] } | null;

  /** ⚠️ Cảnh báo an toàn (JSONB mảng string) */
  @Column({
    name: 'caution_notes',
    type: 'jsonb',
    nullable: false,
    default: () => `'[]'::jsonb`,
  })
  cautionNotes: string[];

  /** Cân nặng (gram) và kích thước (cm) khi đóng gói 1 sản phẩm, dùng tính phí ship. */
  @Column({ name: 'weight_gram', type: 'int', nullable: true })
  weightGram?: number | null;

  @Column({ name: 'length_cm', type: 'int', nullable: true })
  lengthCm?: number | null;

  @Column({ name: 'width_cm', type: 'int', nullable: true })
  widthCm?: number | null;

  @Column({ name: 'height_cm', type: 'int', nullable: true })
  heightCm?: number | null;

  /** 🔍 Vector tìm kiếm toàn văn (điền qua trigger/materialized column) */
  @Column({
    name: 'search_vec',
    type: 'tsvector',
    select: false,
    nullable: true,
  })
  searchVec?: string | null;

  /** 🗂️ Danh mục sản phẩm */
  @ManyToOne(() => Category, (c) => c.products, {
    onDelete: 'RESTRICT',
    onUpdate: 'CASCADE',
    nullable: true,
  })
  @JoinColumn({ name: 'category_id' })
  category?: Relation<Category | null>;

  @RelationId((p: Product) => p.category)
  @Column({ name: 'category_id', type: 'int', nullable: true })
  categoryId?: number | null;

  /** Thương hiệu; null = chưa khai báo. */
  @ManyToOne(() => Brand, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'brand_id' })
  brand?: Relation<Brand | null>;

  @Column({ name: 'brand_id', type: 'int', nullable: true })
  brandId?: number | null;

  /** 🖼️ Ảnh đại diện (thumbnail cho thẻ sản phẩm, đơn hàng, tìm kiếm). Bộ ảnh đầy đủ ở bảng images. */
  @Column({ name: 'image', type: 'text', nullable: true })
  image: string | null;

  /** 🖼️ Ảnh sản phẩm: bảng images (ref_id = product_id), service tự gắn. Không phải cột DB. */
  images?: ImageView[];

  /** Tag Highlight (bảng product_tags), service tự gắn. Không phải cột DB. */
  tags?: TagView[];

  /** 📦 Biến thể (nếu còn dùng: chỉ chứa thông tin thương mại như SKU/giá/tồn kho) */
  @OneToMany(() => ProductVariant, (v) => v.product, { cascade: true })
  variants?: Relation<ProductVariant[] | null>;

  /** Người tạo (dùng chung cột created_by với AuditEntity.createdBy). */
  @ManyToOne(() => User, (user) => user.products)
  @JoinColumn({ name: 'created_by' })
  creator?: Relation<User>;
}

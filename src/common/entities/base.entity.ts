import { Column, CreateDateColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * 4 cột audit cho MỌI entity. created_by / updated_by = user_id người thao tác
 * (service gán từ token; null khi hệ thống tự chạy hoặc dữ liệu cũ).
 * Entity cũ có cột trùng tên property (vd createdAt kiểu/tên cột khác) thì khai báo lại trong entity con — bản con thắng.
 */
export abstract class AuditEntity {
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Column({ name: 'created_by', type: 'int', nullable: true })
  createdBy: number | null;

  @Column({ name: 'updated_by', type: 'int', nullable: true })
  updatedBy: number | null;
}

/**
 * Entity gốc cho bảng MỚI: khoá chính `id` + 4 cột audit.
 * Bảng cũ giữ khoá chính hiện có (product_id, order_id…) và kế thừa AuditEntity,
 * vì đổi tên khoá chính phá FK và API FE đang dùng.
 */
export abstract class AppBaseEntity extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'id' })
  id: number;
}

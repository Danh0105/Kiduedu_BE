// address.entity.ts
import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';
import { AuditEntity } from 'src/common/entities/base.entity';

/** Bản chụp địa chỉ giao hàng của một đơn (orders.shipping_address_id). Không sửa sau khi tạo. */
@Entity('addresses')
export class Address extends AuditEntity {
  @PrimaryGeneratedColumn({ name: 'address_id' })
  addressId: number;

  @Column({ name: 'full_name', length: 100 })
  full_name: string;

  @Column({ name: 'phone_number', length: 20 })
  phone_number: string;

  @Column({ name: 'street', length: 255 })
  street: string;

  @Column({ name: 'ward', length: 100 })
  ward: string;

  @Column({ name: 'district', length: 100 })
  district: string;

  @Column({ name: 'city', length: 100 })
  city: string;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  is_default: boolean;
}

import type { Relation } from 'typeorm';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToMany,
  OneToOne,
  JoinColumn,
  ManyToOne,
  ManyToMany,
  JoinTable,
} from 'typeorm';
import { Order } from '../../orders/entities/order.entity';
import { Cart } from '../../cart/entities/cart.entity';
import { Address } from './address.entity';
import { UserProfileIndividual } from './user_profile_individual.entity';
import { UserProfileBusiness } from './user_profile_business.entity';
import { Role } from '../../role/entities/role.entity';
import { Permission } from '../../permission/entities/permission.entity';
import { UserPermission } from './user-permission.entity';
import { Product } from 'src/products/entities/product.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

export enum CustomerType {
  INDIVIDUAL = 'individual',
  BUSINESS = 'business',
}

@Entity('users')
export class User extends AuditEntity {
  @PrimaryGeneratedColumn()
  user_id: number;

  /* ================= CORE FIELDS (BẮT BUỘC) ================= */

  @Column({ length: 50 })
  username: string;

  @Column({ unique: true, length: 100 })
  email: string;

  @Column({ name: 'phone_number', type: 'varchar', length: 20, nullable: true, select: false })
  phoneNumber: string | null;

  @Column({ length: 255, select: false })
  password_hash: string;

  @ManyToOne(() => Role, { eager: true, nullable: false })
  @JoinColumn({ name: 'role_id' })
  role: Relation<Role>;

  /* ================= OPTIONAL FIELDS ================= */

  @Column({ length: 255, nullable: true })
  images_url?: string;

  @Column({
    type: 'enum',
    enum: CustomerType,
    default: CustomerType.INDIVIDUAL,
    enumName: 'users_customer_type_enum',
  })
  customer_type: CustomerType;

  @Column({ length: 255, nullable: true })
  avatar_url?: string;

  @Column({
    name: 'email_verified',
    type: 'boolean',
    default: false,
  })
  emailVerified: boolean;

  @Column({
    name: 'verify_token',
    type: 'text',
    nullable: true,
  })
  verifyToken?: string;

  /* ================= RELATIONS (KHÔNG BẮT BUỘC KHI TẠO) ================= */

  @OneToMany(() => Order, (order) => order.user)
  orders?: Relation<Order[]>;

  @OneToOne(() => Cart, (cart) => cart.user)
  cart?: Relation<Cart>;

  @OneToMany(() => Address, (address) => address.user)
  addresses?: Relation<Address[]>;

  @OneToOne(() => UserProfileIndividual, (profile) => profile.user)
  profile_individual?: Relation<UserProfileIndividual>;

  @OneToOne(() => UserProfileBusiness, (profile) => profile.user)
  profile_business?: Relation<UserProfileBusiness>;

  @ManyToMany(() => Permission, { eager: true })
  @JoinTable({
    name: 'user_permissions',
    synchronize: false, // UserPermission owns this table, including the granted column.
    joinColumn: { name: 'user_id' },
    inverseJoinColumn: { name: 'permission_id' },
  })
  permissions: Relation<Permission[]>;

  @OneToMany(() => UserPermission, (up) => up.user, { eager: true })
  permissionOverrides: Relation<UserPermission[]>;

  @OneToMany(() => Product, (product) => product.creator)
  products: Relation<Product[]>;
}

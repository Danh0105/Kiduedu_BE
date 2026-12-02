import type { Relation } from 'typeorm';
import { Entity, PrimaryGeneratedColumn, OneToMany, JoinColumn, OneToOne } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { CartItem } from './cart-item.entity';
import { AuditEntity } from 'src/common/entities/base.entity';

@Entity('carts')
export class Cart extends AuditEntity {
  @PrimaryGeneratedColumn()
  cart_id: number;

  @OneToOne(() => User, (user) => user.cart, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @OneToMany(() => CartItem, (item) => item.cart)
  items: Relation<CartItem[]>;
}

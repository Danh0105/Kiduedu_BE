import type { Relation } from 'typeorm';
// src/orders/entities/order.entity.ts
import { Entity, Column, OneToMany, ManyToOne, JoinColumn, Index, AfterLoad } from 'typeorm';
import { OrderItem } from './order-item.entity';
import { User } from '../../users/entities/user.entity';
import { Promotion } from '../../promotions/entities/promotion.entity';
import { AppBaseEntity } from 'src/common/entities/base.entity';
import { Customer } from 'src/customers/entities/customer.entity';
import { TaxInformation } from 'src/tax-information/entities/tax-information.entity';

@Entity('orders')
export class Order extends AppBaseEntity {
  @Column({
    name: 'subtotal',
    type: 'numeric',
    precision: 15,
    scale: 2,
    transformer: {
      to: (v: number) => v,
      from: (v: string) => Number(v),
    },
  })
  subtotal: number;

  @Column({
    name: 'discount_amount',
    type: 'numeric',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: {
      to: (v: number) => v,
      from: (v: string) => Number(v),
    },
  })
  discountAmount: number;

  @Column({
    name: 'total_amount',
    type: 'numeric',
    precision: 15,
    scale: 2,
    transformer: {
      to: (v: number) => v,
      from: (v: string) => Number(v),
    },
  })
  totalAmount: number;

  @Column({
    name: 'status',
    type: 'varchar',
    default: 'Pending',
  })
  status: string;

  @Column({
    name: 'order_date',
    type: 'timestamptz',
    default: () => 'now()',
  })
  orderDate: Date;

  /** Tài khoản đã đặt đơn (null: khách không đăng nhập). Khách hàng của đơn là customer_id. */
  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @Index('orders_customer_id_idx')
  @Column({ name: 'customer_id', type: 'int', nullable: true })
  customerId: number | null;

  @Column({ name: 'promotion_id', type: 'int', nullable: true })
  promotionId: number | null;

  /** Sale phụ trách đơn (users.user_id), chốt lúc tạo đơn từ customer_sale; KPI sale tính theo cột này. */
  @Column({ name: 'sale_id', type: 'int', nullable: true })
  saleId: number | null;

  // ====== Quan hệ ======

  @ManyToOne(() => User, (user) => user.orders, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'user_id' })
  user?: Relation<User | null>;

  @ManyToOne(() => Customer, (customer) => customer.orders, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'customer_id' })
  customer?: Relation<Customer | null>;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'sale_id' })
  sale?: Relation<User | null>;

  @ManyToOne(() => Promotion, (promo) => promo.orders, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'promotion_id' })
  promotion?: Relation<Promotion | null>;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: ['remove'] })
  items: Relation<OrderItem[]>;

  // ====== Giao hàng (bản chụp lúc đặt, không phụ thuộc sổ địa chỉ) ======

  @Column({ name: 'recipient_name', type: 'varchar', length: 100, nullable: true })
  recipientName: string | null;

  @Column({ name: 'recipient_phone', type: 'varchar', length: 20, nullable: true })
  recipientPhone: string | null;

  /** Địa chỉ đầy đủ: "số nhà đường, phường/xã, quận/huyện, tỉnh/thành". */
  @Column({ name: 'full_address', type: 'varchar', length: 500, nullable: true })
  fullAddress: string | null;

  /** Tách riêng để tính phí / tạo vận đơn với hãng vận chuyển và báo cáo theo khu vực. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  ward: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  district: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  city: string | null;

  /** Phí ship GHN dự kiến lúc đặt; người nhận trả shipper, không nằm trong totalAmount. */
  @Column({ name: 'shipping_fee_estimate', type: 'int', nullable: true })
  shippingFeeEstimate: number | null;

  /** Số ngày hẹn thêm vì lúc đặt không đủ hàng; 0 = đủ hàng. */
  @Column({ name: 'backorder_days', type: 'int', default: 0 })
  backorderDays: number;

  /** Ngày giao dự kiến lúc đặt (GHN + backorderDays); null = GHN chưa báo được. */
  @Column({ name: 'expected_delivery_at', type: 'timestamptz', nullable: true })
  expectedDeliveryAt: Date | null;

  // ====== Xuất hoá đơn VAT (bản chụp; invoiceName != null = khách lấy hoá đơn) ======

  @Column({ name: 'tax_information_id', type: 'int', nullable: true })
  taxInformationId: number | null;

  @ManyToOne(() => TaxInformation, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'tax_information_id' })
  taxInformation?: Relation<TaxInformation | null>;

  @Column({ name: 'invoice_buyer_type', type: 'varchar', length: 20, nullable: true })
  invoiceBuyerType: 'company' | 'individual' | null;

  @Column({ name: 'invoice_name', type: 'varchar', length: 255, nullable: true })
  invoiceName: string | null;

  @Column({ name: 'invoice_tax_code', type: 'varchar', length: 14, nullable: true })
  invoiceTaxCode: string | null;

  @Column({ name: 'invoice_address', type: 'varchar', length: 500, nullable: true })
  invoiceAddress: string | null;

  @Column({ name: 'invoice_email', type: 'varchar', length: 100, nullable: true })
  invoiceEmail: string | null;

  @Column({ name: 'invoice_buyer_name', type: 'varchar', length: 100, nullable: true })
  invoiceBuyerName: string | null;

  /**
   * Giai đoạn chuyển tiếp: Admin/FE cũ đọc order.shippingAddress (camel + snake).
   * Dựng lại từ các cột mới; street = địa chỉ đầy đủ. Bỏ khi FE đã đọc recipientName / fullAddress.
   */
  shippingAddress?: ReturnType<typeof legacyShippingAddress> | null;

  @AfterLoad()
  protected fillLegacyShippingAddress() {
    this.shippingAddress = legacyShippingAddress(this);
  }

  @Column({
    name: 'payment_method',
    type: 'varchar',
    length: 30,
    default: 'cod',
  })
  paymentMethod: 'cod' | 'momo' | 'vnpay' | 'vietqr';

  @Column({
    name: 'payment_status',
    type: 'varchar',
    length: 30,
    default: 'Pending',
  })
  paymentStatus: 'Pending' | 'Paid' | 'Failed' | 'Cancelled' | 'Expired';
  @Column({ name: 'trans_id', type: 'varchar', length: 50, nullable: true })
  transId: string | null;

  @Column({ name: 'bank_trans_id', type: 'varchar', length: 50, nullable: true, unique: true })
  bankTransId: string | null;
}

export function legacyShippingAddress(
  o: Partial<Pick<Order, 'recipientName' | 'recipientPhone' | 'fullAddress'>>,
) {
  if (o.recipientName == null && o.recipientPhone == null && o.fullAddress == null) return null;
  return {
    fullName: o.recipientName ?? null,
    phoneNumber: o.recipientPhone ?? null,
    full_name: o.recipientName ?? null,
    phone_number: o.recipientPhone ?? null,
    street: o.fullAddress ?? null,
    ward: '',
    district: '',
    city: '',
  };
}

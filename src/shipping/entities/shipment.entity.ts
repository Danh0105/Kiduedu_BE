import { Column, Entity } from 'typeorm';
import { AppBaseEntity } from 'src/common/entities/base.entity';

/** Vận đơn GHN. status giữ nguyên mã của GHN (ready_to_pick, delivering, delivered, cancel…). */
@Entity('shipments')
export class Shipment extends AppBaseEntity {
  @Column({ name: 'order_id', type: 'int' })
  orderId: number;

  @Column({ name: 'ghn_order_code', type: 'varchar', length: 50, unique: true })
  ghnOrderCode: string;

  @Column({ name: 'client_order_code', type: 'varchar', length: 50, unique: true })
  clientOrderCode: string;

  @Column({ type: 'varchar', length: 40, default: 'ready_to_pick' })
  status: string;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ name: 'weight_gram', type: 'int' })
  weightGram: number;

  @Column({ name: 'length_cm', type: 'int' })
  lengthCm: number;

  @Column({ name: 'width_cm', type: 'int' })
  widthCm: number;

  @Column({ name: 'height_cm', type: 'int' })
  heightCm: number;

  @Column({ name: 'cod_amount', type: 'int', default: 0 })
  codAmount: number;

  /** Phí ship, người nhận trả cho shipper. */
  @Column({ type: 'int', default: 0 })
  fee: number;

  @Column({ name: 'expected_delivery_time', type: 'timestamptz', nullable: true })
  expectedDeliveryTime: Date | null;

  @Column({ name: 'last_event_at', type: 'timestamptz', nullable: true })
  lastEventAt: Date | null;

  @Column({ name: 'sync_error', type: 'text', nullable: true })
  syncError: string | null;
}

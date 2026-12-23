import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersModule } from 'src/orders/order.module';
import { Shipment } from './entities/shipment.entity';
import { GhnModule } from './ghn.module';
import { ShippingController } from './shipping.controller';
import { ShippingService } from './shipping.service';

@Module({
  imports: [TypeOrmModule.forFeature([Shipment]), GhnModule, OrdersModule],
  controllers: [ShippingController],
  providers: [ShippingService],
})
export class ShippingModule {}

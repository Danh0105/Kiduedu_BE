import { Global, Module } from '@nestjs/common';
import { RealtimePublisher } from './realtime.publisher';
import { OrderRealtimeSubscriber } from './order-realtime.subscriber';

/** Realtime: BE publish lên Redis; service realtime-services (Socket.IO) đẩy tới Admin/FE. */
@Global()
@Module({
  providers: [RealtimePublisher, OrderRealtimeSubscriber],
  exports: [RealtimePublisher, OrderRealtimeSubscriber],
})
export class RealtimeModule {}

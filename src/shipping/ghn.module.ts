import { Module } from '@nestjs/common';
import { GhnClient } from './ghn.client';
import { ShippingQuoteService } from './shipping-quote.service';

/** Phần không phụ thuộc OrdersModule, để checkout dùng được mà không import vòng. */
@Module({
  providers: [GhnClient, ShippingQuoteService],
  exports: [GhnClient, ShippingQuoteService],
})
export class GhnModule {}

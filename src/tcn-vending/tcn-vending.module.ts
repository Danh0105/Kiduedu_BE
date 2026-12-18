import { Body, Controller, Global, Headers, Module, Post } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { TcnVendingService } from './tcn-vending.service';

@Controller('internal/vending-orders')
class TcnVendingController {
  constructor(private readonly vending: TcnVendingService) {}

  @Public()
  @Post()
  create(@Headers('authorization') auth: string | undefined, @Headers('idempotency-key') key: string | undefined,
    @Body() data: unknown) {
    return this.vending.create(auth, key, data);
  }
}

@Global()
@Module({ controllers: [TcnVendingController], providers: [TcnVendingService], exports: [TcnVendingService] })
export class TcnVendingModule {}

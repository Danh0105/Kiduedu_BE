import { IsInt, Min } from 'class-validator';
// dto/update-order-status.dto.ts
import { IsEnum } from 'class-validator';
import { OrderStatus } from '../order-status.enum';

export class UpdateOrderStatusDto {
  @IsInt() @Min(1) adminId: number;
  @IsEnum(OrderStatus)
  status: OrderStatus;
}

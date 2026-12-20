import { Type } from 'class-transformer';
import { IsEnum, IsInt, Min } from 'class-validator';
import { OrderStatus } from '../order-status.enum';

export class UpdateOrderStatusDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  adminId: number;

  @IsEnum(OrderStatus)
  status: OrderStatus;
}

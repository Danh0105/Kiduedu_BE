import { IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { CheckoutDto } from 'src/orders/dto/checkout.dto';

export { AddressDto, PaymentMethod } from 'src/orders/dto/checkout.dto';

export enum PaymentStatus {
  PENDING = 'Pending',
  PAID = 'PAID',
  FAILED = 'FAILED',
}

/**
 * Body của /users/register*, /auth/register (thực chất là đặt hàng). Các trường cũ FE còn gửi
 * được chấp nhận nhưng bỏ qua.
 */
export class CreateUserDto extends CheckoutDto {
  @IsOptional()
  @IsInt()
  id?: number;

  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsString()
  role?: string;

  @IsOptional()
  @IsEnum(PaymentStatus)
  paymentStatus?: PaymentStatus;
}

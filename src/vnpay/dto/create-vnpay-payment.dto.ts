import { Transform, Type } from 'class-transformer';
import { IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, MaxLength } from 'class-validator';

/** POST /vnpay/create-payment (FE gửi orderId dạng số; VNPay cần chuỗi vnp_TxnRef). */
export class CreateVnpayPaymentDto {
  @Type(() => Number)
  @IsNumber({}, { message: 'Số tiền không hợp lệ' })
  @IsPositive({ message: 'Số tiền không hợp lệ' })
  amount: number;

  @Transform(({ value }: { value: unknown }) => (typeof value === 'number' ? String(value) : value))
  @IsString({ message: 'Mã đơn hàng không hợp lệ' })
  @IsNotEmpty({ message: 'Mã đơn hàng không hợp lệ' })
  @MaxLength(100)
  orderId: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  orderDescription?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  orderType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  bankCode?: string;
}

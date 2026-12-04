import { IsString } from 'class-validator';

export class CustomerLookupDto {
  @IsString({ message: 'Số điện thoại không hợp lệ' })
  phone: string;
}

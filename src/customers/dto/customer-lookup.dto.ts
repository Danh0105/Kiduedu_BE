import { IsString, MaxLength } from 'class-validator';

export class CustomerLookupDto {
  @IsString({ message: 'Số điện thoại không hợp lệ' })
  @MaxLength(30, { message: 'Số điện thoại không hợp lệ' })
  phone: string;
}

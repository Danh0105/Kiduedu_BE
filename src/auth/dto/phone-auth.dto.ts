import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class PhoneCheckDto {
  @IsString({ message: 'Số điện thoại không hợp lệ' })
  phone: string;
}

export class PhoneLoginDto extends PhoneCheckDto {
  @IsString({ message: 'Mật khẩu không hợp lệ' })
  password: string;
}

export class PhoneRegisterDto extends PhoneCheckDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Họ tên không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng nhập họ tên' })
  @MaxLength(50, { message: 'Họ tên tối đa 50 ký tự' })
  fullName: string;

  @IsString({ message: 'Mật khẩu không hợp lệ' })
  @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
  password: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @MaxLength(100, { message: 'Email tối đa 100 ký tự' })
  email?: string;
}

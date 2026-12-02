import { IsOptional, IsString } from 'class-validator';
/** Gửi email, username hoặc SĐT trong trường `email` hay `username`. */
export class LoginDto {
  @IsOptional()
  @IsString()
  email?: string;
  @IsOptional()
  @IsString()
  username?: string;
  @IsString()
  password: string;
}

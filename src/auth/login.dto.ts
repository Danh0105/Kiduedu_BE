import { IsOptional, IsString } from 'class-validator';
/** Đăng nhập bằng email hoặc tên đăng nhập: gửi `email` (có thể là username) hoặc `username`. */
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

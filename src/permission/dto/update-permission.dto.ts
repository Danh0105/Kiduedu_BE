import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { BasePermissionDto } from './base-permission.dto';

export class UpdatePermissionDto extends BasePermissionDto {
  /** Admin UI gửi kèm code khi sửa permission. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  code?: string;
}

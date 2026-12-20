import { IsNotEmpty, IsString } from 'class-validator';
import { BasePermissionDto } from './base-permission.dto';

export class CreatePermissionDto extends BasePermissionDto {
  @IsString()
  @IsNotEmpty()
  code: string;
}

import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class UpdateUserRoleDto {
  @Type(() => Number)
  @IsInt({ message: 'Vai trò không hợp lệ' })
  @Min(1, { message: 'Vai trò không hợp lệ' })
  roleId: number;
}

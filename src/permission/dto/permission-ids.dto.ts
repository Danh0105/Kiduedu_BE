import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, Min } from 'class-validator';

/** Body { permissionIds: number[] } cho gán/gỡ quyền của role hoặc user. */
export class PermissionIdsDto {
  @IsArray({ message: 'permissionIds phải là mảng' })
  @ArrayMaxSize(1000)
  @Type(() => Number)
  @IsInt({ each: true, message: 'permissionIds chỉ chứa số nguyên' })
  @Min(1, { each: true })
  permissionIds: number[];
}

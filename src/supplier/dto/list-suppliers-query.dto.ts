import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

/** GET /suppliers?keyword|q=&page=&limit=&createdBy=none|<user id> */
export class ListSuppliersQueryDto {
  @IsOptional() @IsString() @MaxLength(255) keyword?: string;
  /** Tên cũ của keyword. */
  @IsOptional() @IsString() @MaxLength(255) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  /** Service mặc định 100, tối đa 200. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  /** 'none' = của Kidoedu; số = user id cửa hàng; bỏ trống = tất cả. */
  @IsOptional()
  @IsString()
  @Matches(/^(none|\d+)?$/, { message: 'createdBy phải là "none" hoặc user id' })
  createdBy?: string;
}

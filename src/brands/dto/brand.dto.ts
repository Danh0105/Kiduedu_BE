import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { ToIdList } from 'src/products/dto/validators';

const CleanName = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value,
  );

/** GET /brands?category_id=1,2&status=1|0|all */
export class ListBrandsQueryDto {
  /** Chỉ đếm sản phẩm thuộc danh mục này và các danh mục con. */
  @IsOptional() @ToIdList() @IsInt({ each: true }) @Min(1, { each: true }) category_id?: number[];
  @IsOptional() @IsIn(['0', '1', 'all']) status?: '0' | '1' | 'all';
}

/** POST /brands — { name } */
export class CreateBrandDto {
  @CleanName()
  @IsString()
  @IsNotEmpty({ message: 'Tên thương hiệu là bắt buộc' })
  @MaxLength(100)
  name: string;
}

/** PATCH /brands/:id — { name?, status? } */
export class UpdateBrandDto {
  @IsOptional()
  @CleanName()
  @IsString()
  @IsNotEmpty({ message: 'Tên thương hiệu là bắt buộc' })
  @MaxLength(100)
  name?: string;
  @IsOptional() @Type(() => Number) @IsIn([0, 1]) status?: number;
}

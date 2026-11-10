import { IsString, IsInt, IsOptional, IsObject, IsIn } from 'class-validator';

export class CreateProductVariantDto {
  @IsString() variantName: string;
  @IsOptional() @IsString() sku?: string;
  @IsOptional() @IsString() barcode?: string;
  @IsOptional() @IsInt() @IsIn([0, 1]) status?: number;
  @IsOptional() @IsObject() specs?: Record<string, any> | any[];
  @IsOptional() @IsString() imageUrl?: string;
}

import { IsString, IsNumber, IsOptional, IsIn, Min, IsDateString } from 'class-validator';

export class CreateProductVariantPriceDto {
  @IsNumber() @Min(0) price: number;
  @IsIn(['base', 'promo']) priceType: string;
  @IsOptional() @IsString() currencyCode?: string;
  @IsOptional() @IsDateString() startAt?: string;
  @IsOptional() @IsDateString() endAt?: string;
}

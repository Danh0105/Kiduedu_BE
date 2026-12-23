import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AddressDto } from 'src/orders/dto/checkout.dto';

export class QuoteItemDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(2_147_483_647) variantId: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000) quantity: number;
}

/** POST /shipping/quote */
export class ShippingQuoteDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => QuoteItemDto)
  items: QuoteItemDto[];

  @ValidateNested()
  @Type(() => AddressDto)
  address: AddressDto;
}

/** Kiện hàng thực tế admin cân đo khi đóng gói. */
export class CreateShipmentDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(50_000) weightGram: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(200) lengthCm: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(200) widthCm: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(200) heightCm: number;

  @IsOptional()
  @IsIn(['KHONGCHOXEMHANG', 'CHOXEMHANGKHONGTHU', 'CHOTHUHANG'])
  requiredNote?: string;

  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class CancelShipmentDto {
  @IsOptional() @IsString() @MaxLength(255) reason?: string;
}

export class PrintQueryDto {
  @IsOptional() @IsIn(['A5', '80x80', '52x70']) size: string = 'A5';
}

/** Các trường dùng tới trong callback trạng thái của GHN (tên PascalCase theo tài liệu). */
export class GhnWebhookDto {
  @IsInt() ShopID: number;
  @IsString() OrderCode: string;
  @IsString() Type: string;
  @IsString() Status: string;
  @IsISO8601() Time: string;
  @IsOptional() @IsString() Reason?: string;
  @IsOptional() @IsString() PartialReturnCode?: string;
  @IsOptional() @IsInt() TotalFee?: number;
}

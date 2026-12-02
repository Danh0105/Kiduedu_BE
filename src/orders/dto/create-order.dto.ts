// src/orders/dto/create-order.dto.ts
import {
  IsInt,
  IsOptional,
  IsObject,
  IsString,
  IsArray,
  ValidateNested,
  Min,
  Max,
  IsEnum,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AddressDto } from 'src/users/dto/create-user.dto';
import { OrderItemInputDto } from './order-item-input.dto';

/**
 * Các phương thức thanh toán cho phép
 * (Không cho client gửi linh tinh)
 */
export enum CreateOrderPaymentMethod {
  COD = 'cod',
  MOMO = 'momo',
  VNPAY = 'vnpay',
}

export class CreateOrderDto {
  /* ================= USER ================= */

  @IsOptional()
  @IsInt()
  @Min(1)
  userId?: number;

  /* ================= SHIPPING ================= */

  @ValidateIf(
    (dto) =>
      dto.shippingAddress !== undefined || (!dto.address && dto.customerAddressId === undefined),
  )
  @IsString()
  shippingAddress?: string;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  customerAddressId?: number;

  /* ================= PROMOTION ================= */

  @IsOptional()
  @IsInt()
  promotionId?: number;

  /* ================= PAYMENT ================= */

  @IsEnum(CreateOrderPaymentMethod)
  paymentMethod: CreateOrderPaymentMethod;

  /* ================= ITEMS ================= */

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items: OrderItemInputDto[];
}

import { PickType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  IsEnum,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CreateCustomerAddressDto } from 'src/customer-address/dto/customer-address.dto';
import { CustomerType } from 'src/customers/entities/customer.entity';
import { CheckoutDto } from 'src/orders/dto/checkout.dto';
import { CreateTaxInformationDto } from 'src/tax-information/dto/tax-information.dto';

/** Tháng tính KPI, dạng YYYY-MM; bỏ trống = tháng hiện tại (giờ Việt Nam). */
export class MonthQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month phải có dạng YYYY-MM' })
  month?: string;
}

export class SalePageQueryDto extends MonthQueryDto {
  @IsOptional()
  @IsString()
  keyword?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

/** Sale nhập khách mình giới thiệu. */
export class CreateSaleCustomerDto {
  @IsString()
  @IsNotEmpty({ message: 'Họ tên không được để trống' })
  @MaxLength(100)
  fullName: string;

  @IsString()
  @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
  phone: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  email?: string;

  @IsOptional()
  @IsEnum(CustomerType)
  customerType?: CustomerType;

  /** Địa chỉ giao hàng đầu tiên (vào sổ địa chỉ của khách). */
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateCustomerAddressDto)
  address?: CreateCustomerAddressDto;

  /** Thông tin xuất hoá đơn (khách doanh nghiệp). */
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateTaxInformationDto)
  taxInformation?: CreateTaxInformationDto;
}

/** Sale tạo đơn cho khách của mình. Giá lấy theo giá bán hiện hành (sale không tự đặt giá). */
export class CreateSaleOrderDto extends PickType(CheckoutDto, [
  'items',
  'paymentMethod',
  'address',
  'customerAddressId',
  'invoice',
  'promotionId',
] as const) {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  customerId: number;
}

export class SaleProductQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}

/** Admin gán / bỏ sale giới thiệu cho khách. saleId = null: bỏ gán. */
export class AssignSaleDto {
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  saleId: number | null;
}

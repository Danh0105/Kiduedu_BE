import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class CreateCustomerAddressDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(50)
  label?: string | null;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fullName: string;

  @Trim()
  @IsString()
  @Matches(/^(?:[0-9]{9,11}|\+84[0-9]{9,11})$/, {
    message: 'phoneNumber phải có 9–11 chữ số, có thể thêm tiền tố +84',
  })
  phoneNumber: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  street: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  ward: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  district: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateCustomerAddressDto extends PartialType(CreateCustomerAddressDto, {
  skipNullProperties: false,
}) {}

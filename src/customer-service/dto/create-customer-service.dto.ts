import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateCustomerServiceDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  @IsNotEmpty()
  slug: string;
}

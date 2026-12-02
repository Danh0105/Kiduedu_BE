import { IsBoolean } from 'class-validator';

export class UpdatePaymentMethodDto {
  @IsBoolean()
  enabled: boolean;
}

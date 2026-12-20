import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ReceiveTransferDto {
  @IsString()
  @IsNotEmpty({ message: 'Thiếu mã phiếu chuyển' })
  @MaxLength(255)
  transferCode: string;
}

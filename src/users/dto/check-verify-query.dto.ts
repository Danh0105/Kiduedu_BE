import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CheckVerifyQueryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  email: string;
}

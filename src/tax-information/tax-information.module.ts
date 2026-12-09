import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomersModule } from 'src/customers/customers.module';
import {
  AdminTaxInformationController,
  MyTaxInformationController,
  SaleTaxInformationController,
  TaxLookupController,
} from './tax-information.controller';
import { TaxInformation } from './entities/tax-information.entity';
import { TaxInformationService } from './tax-information.service';
import { TaxLookupService } from './tax-lookup.service';

/** Thông tin xuất hoá đơn VAT của khách (tax_information) + tra cứu MST gợi ý. */
@Module({
  imports: [TypeOrmModule.forFeature([TaxInformation]), CustomersModule, CacheModule.register()],
  controllers: [
    MyTaxInformationController,
    AdminTaxInformationController,
    SaleTaxInformationController,
    TaxLookupController,
  ],
  providers: [TaxInformationService, TaxLookupService],
  exports: [TaxInformationService],
})
export class TaxInformationModule {}

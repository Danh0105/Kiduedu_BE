import { DATABASE_ENTITIES } from './database/entities';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import * as Joi from 'joi';

import { SearchModule } from './search/search.module';
import { MomoModule } from './momo/momo.module';
import { StatisticsModule } from './statistics/statistics.module';
import { CartModule } from './cart/cart.module';
import { PromotionsModule } from './promotions/promotions.module';
import { RealtimeModule } from './realtime/realtime.module';
/* import { OrdersModule } from './orders/order.module';
 */ import { CategoriesModule } from './categories/category.module';
import { ProductModule } from './products/product.module';
import { AuthModule } from './auth/auth.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PolicyModule } from './policy/policy.module';
import { CustomerServiceModule } from './customer-service/customer-service.module';
import { FeedbackModule } from './feedback/feedback.module';
import { OrdersModule } from './orders/order.module';
import { PaymentMethodsModule } from './payment-methods/payment-methods.module';
import { FinanceModule } from './finance/finance.module';
import { BannerModule } from './banners/banner.module';
import { ChatbotModule } from './chatbot/chatbot.module';
import { VnpayModule } from './vnpay/vnpay.module';
import { InqBillModule } from './viettinbank/inq-bill/inq-bill.module';
import { NotifyBillModule } from './viettinbank/notify-bill/notify-bill.module';
import { VietQrModule } from './viettinbank/vietqr/vietqr.module';
import { TcnVendingModule } from './tcn-vending/tcn-vending.module';
import { ParticipantsModule } from './participants/participants.module';
import { TtsModule } from './tts/tts.module';
import { AdminActivityModule } from './admin/admin-activity.module';
import { TrackingModule } from './tracking/tracking.module';
import { CacheModule } from '@nestjs/cache-manager';
import KeyvRedis from '@keyv/redis';
import { Warehouse } from './warehouse/warehouse.entity';
import { WarehouseModule } from './warehouse/warehouse.module';
import { InventoryDailySnapshotModule } from './inventory-daily-snapshot/inventory-daily-snapshot.module';
import { InventoryTransactionModule } from './inventory-transactions/inventory-transaction.module';
import { InventoryTransferModule } from './inventory-transfer/inventory-transfer.module';
import { InventoryIssueModule } from './inventory-issues/inventory-issue.module';
import { InventoryReceiptModule } from './inventory-receipt/inventory-receipt.module';
import { InventoryModule } from './inventory/inventory.module';
import { SupplierModule } from './supplier/supplier.module';
import { DocumentNumberModule } from './common/document-number/document-number.service';
import { ProductDetailsModule } from './product-details/product-details.module';
import { AttributesModule } from './attributes/attributes.module';
import { TagsModule } from './tags/tags.module';
import { BrandsModule } from './brands/brands.module';
import { ProductUnitsModule } from './product-units/product-units.module';
import { InventoryPlatformModule } from './inventory-platform/inventory-platform.module';
import { CustomersModule } from './customers/customers.module';
import { CustomerProductsModule } from './customer-products/customer-products.module';
import { SalesModule } from './sales/sales.module';
import { ManufacturingModule } from './manufacturing/manufacturing.module';
import { TaxInformationModule } from './tax-information/tax-information.module';
import { ShippingModule } from './shipping/shipping.module';
@Module({
  imports: [
    CacheModule.registerAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => ({
        stores: [
          new KeyvRedis({
            socket: {
              host: cfg.get<string>('REDIS_HOST', '127.0.0.1'),
              port: Number(cfg.get('REDIS_PORT', 6379)),
            },
          }),
        ],
        ttl: 60_000,
      }),
    }),
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
      validationSchema: Joi.object({
        POSTGRES_HOST: Joi.string().required(),
        POSTGRES_PORT: Joi.number().default(5432),
        POSTGRES_USER: Joi.string().required(),
        POSTGRES_PASSWORD: Joi.string().required(),
        POSTGRES_DB: Joi.string().required(),
        REDIS_HOST: Joi.string().default('127.0.0.1'),
        REDIS_PORT: Joi.number().default(6379),

        NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),

        INVENTORY_PROVIDER: Joi.string().valid('legacy', 'platform').default('legacy'),
        INVENTORY_PLATFORM_URL: Joi.when('INVENTORY_PROVIDER', {
          is: 'platform',
          then: Joi.string().uri().required(),
          otherwise: Joi.string().allow('').optional(),
        }),
        INVENTORY_TENANT_ID: Joi.when('INVENTORY_PROVIDER', {
          is: 'platform',
          then: Joi.string().required(),
        }),
        INVENTORY_CLIENT_ID: Joi.when('INVENTORY_PROVIDER', {
          is: 'platform',
          then: Joi.string().required(),
        }),
        INVENTORY_CLIENT_SECRET: Joi.when('INVENTORY_PROVIDER', {
          is: 'platform',
          then: Joi.string().required(),
        }),
        INVENTORY_DEFAULT_WAREHOUSE_ID: Joi.number().integer().min(1).optional(),
      }).prefs({ allowUnknown: true, abortEarly: false }),
    }),

    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => {
        const isProd = cfg.get<'development' | 'production' | 'test'>('NODE_ENV') === 'production';
        return {
          type: 'postgres',
          host: cfg.get<string>('POSTGRES_HOST', '127.0.0.1'),
          port: Number(cfg.get<string>('POSTGRES_PORT', '5432')),
          username: cfg.get<string>('POSTGRES_USER', 'postgres'),
          password: cfg.get<string>('POSTGRES_PASSWORD', 'postgres'),
          database: cfg.get<string>('POSTGRES_DB', 'nestjs_db'),

          keepConnectionAlive: true,
          extra: {
            application_name: 'nestjs-app',
            keepAlive: true,
            connectionTimeoutMillis: 10000,
            idleTimeoutMillis: 30000,
            max: 10,
          },
          ssl:
            cfg.get<string>('POSTGRES_SSL', isProd ? 'true' : 'false') === 'true'
              ? { rejectUnauthorized: true }
              : false,
          entities: DATABASE_ENTITIES,
          autoLoadEntities: true,
          synchronize: false,
          dropSchema: false,
          retryAttempts: 10,
          retryDelay: 2000,
          logging: isProd ? ['error'] : ['error', 'warn'],
          migrations: ['dist/migrations/*.js'],
        };
      },
    }),

    AuthModule,
    ProductModule,
    CategoriesModule,
    /*     OrdersModule,
     */
    PromotionsModule,
    RealtimeModule,
    CartModule,
    StatisticsModule,
    FeedbackModule,
    MomoModule,
    VnpayModule,
    InqBillModule,
    SearchModule,
    PolicyModule,
    CustomerServiceModule,
    CustomersModule,
    CustomerProductsModule,
    SalesModule,
    ManufacturingModule,
    TaxInformationModule,
    ShippingModule,
    OrdersModule,
    PaymentMethodsModule,
    FinanceModule,
    BannerModule,
    ChatbotModule,
    NotifyBillModule,
    VietQrModule,
    TcnVendingModule,
    ParticipantsModule,
    TtsModule,
    AdminActivityModule,
    TrackingModule,
    WarehouseModule,
    InventoryModule,
    InventoryReceiptModule,
    InventoryIssueModule,
    InventoryTransferModule,
    InventoryTransactionModule,
    InventoryDailySnapshotModule,
    SupplierModule,
    DocumentNumberModule,
    ProductDetailsModule,
    AttributesModule,
    TagsModule,
    BrandsModule,
    ProductUnitsModule,
    InventoryPlatformModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

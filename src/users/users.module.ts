import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomersModule } from 'src/customers/customers.module';
import { OrdersModule } from 'src/orders/order.module';
import { UsersService } from './users.service';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { Role } from '../role/entities/role.entity';
import { RolesModule } from 'src/role/roles.module';
import { UserPermission } from './entities/user-permission.entity';

@Module({
  imports: [
    CustomersModule,
    OrdersModule,
    TypeOrmModule.forFeature([User, UserPermission]),
    RolesModule,
  ],

  providers: [UsersService],
  exports: [UsersService],
  controllers: [UsersController],
})
export class UsersModule {}

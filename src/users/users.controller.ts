import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
  Delete,
  Param,
  ParseIntPipe,
  Req,
  Patch,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { CustomerType } from 'src/customers/entities/customer.entity';
import { CreateUserAdminDto } from './dto/create-user-admin';
import {
  OptionalJwtAuthGuard,
  checkoutCustomerId,
  checkoutOptions,
} from 'src/auth/optional-jwt-auth.guard';
import type { CheckoutPrincipal } from 'src/auth/optional-jwt-auth.guard';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { RolesGuard } from 'src/auth/roles.guard';
import { Roles } from 'src/auth/roles.decorator';
import { Permissions } from 'src/auth/permissions.decorator';
import type { AuthRequest } from 'src/common/auth/auth-request';
import { PermissionIdsDto } from 'src/permission/dto/permission-ids.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';
import { CheckVerifyQueryDto } from './dto/check-verify-query.dto';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  /**
   * API chung: Đăng ký user (cá nhân hoặc doanh nghiệp)
   * - Nếu không truyền customerType => mặc định là cá nhân
   */
  @UseGuards(OptionalJwtAuthGuard)
  @Post('register')
  async register(@Body() createUserDto: CreateUserDto, @Req() req: { user?: CheckoutPrincipal }) {
    return this.usersService.createUser(
      createUserDto,
      checkoutCustomerId(req.user),
      checkoutOptions(req.user),
    );
  }

  /**
   * API đăng ký doanh nghiệp
   * - Tự động set customerType = BUSINESS
   */
  @UseGuards(OptionalJwtAuthGuard)
  @Post('register-business')
  async registerBusiness(
    @Body() createUserDto: CreateUserDto,
    @Req() req: { user?: CheckoutPrincipal },
  ) {
    return this.usersService.createUser(
      {
        ...createUserDto,
        customerType: CustomerType.BUSINESS,
      },
      checkoutCustomerId(req.user),
      checkoutOptions(req.user),
    );
  }

  /**
   * API đăng ký cá nhân
   * - Tự động set customerType = INDIVIDUAL
   */
  @UseGuards(OptionalJwtAuthGuard)
  @Post('register-individual')
  async registerIndividual(
    @Body() createUserDto: CreateUserDto,
    @Req() req: { user?: CheckoutPrincipal },
  ) {
    return this.usersService.createUser(
      {
        ...createUserDto,
        customerType: CustomerType.INDIVIDUAL,
      },
      checkoutCustomerId(req.user),
      checkoutOptions(req.user),
    );
  }

  /*  @Get("verify-email")
   async verifyEmail(@Query("token") token: string, @Res() res: Response) {
     try {
       await this.usersService.verifyEmail(token);
       return res.redirect("https://www.kidoedu.edu.vn/verify-success");
     } catch (err) {
       return res.redirect("https://www.kidoedu.edu.vn/verify-failed");
     }
   } */

  @Get('check-verify')
  async checkVerify(@Query() query: CheckVerifyQueryDto) {
    const user = await this.usersService.findByEmail(query.email);
    return { verified: user?.emailVerified ?? false };
  }
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('permissions')
  async getUsersWithPermissions() {
    return this.usersService.findUsersWithPermissions();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get(':id/permissions')
  getUserPermissions(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.getEffectivePermissions(id);
  }
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Post(':id/permissions')
  grantUserPermissions(@Param('id', ParseIntPipe) id: number, @Body() body: PermissionIdsDto) {
    return this.usersService.grantUserPermissions(id, body.permissionIds);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Delete(':id/permissions')
  revokeUserPermissions(@Param('id', ParseIntPipe) id: number, @Body() body: PermissionIdsDto) {
    return this.usersService.revokeUserPermissions(id, body.permissionIds);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get()
  async getAllUsers() {
    return this.usersService.findAllPaginated();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Permissions('user.create')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createUserByAdmin(@Body() dto: CreateUserAdminDto) {
    return this.usersService.createAdmin(dto);
  }
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Delete(':id')
  async deleteUser(@Param('id', ParseIntPipe) id: number, @Req() req: AuthRequest) {
    const adminId = Number(req.user.user_id);
    return this.usersService.deleteUserByAdmin(id, adminId);
  }
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Patch(':id')
  updateUserRole(@Param('id', ParseIntPipe) id: number, @Body() body: UpdateUserRoleDto) {
    return this.usersService.updateUserRole(id, body.roleId);
  }
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get(':id')
  async getUserById(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.findById(id);
  }
}

import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import type { User } from '../users/entities/user.entity';
import * as bcrypt from 'bcryptjs';
import { PhoneAuthRateLimiter } from './phone-auth-rate-limiter';
import { maskName } from 'src/common/mask-name';
import type { CheckoutDto } from 'src/orders/dto/checkout.dto';
import type { Role } from 'src/role/entities/role.entity';
import type { RegisterDto } from './register.dto';

/** User đã xác thực (không có password_hash) dùng để ký JWT. */
export interface TokenSubject {
  user_id: number;
  email: string;
  role: Pick<Role, 'id' | 'name'> & { permissions?: { code: string }[] };
  warehouseId?: number | null;
}

@Injectable()
export class AuthService {
  private readonly phoneRateLimiter = new PhoneAuthRateLimiter();

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
  ) {}

  /** login: email (có "@") hoặc tên đăng nhập, không phân biệt hoa thường. */
  async validateUser(login: string, password: string, ip: string) {
    const user = await this.usersService.findByLogin(login);
    if (user?.phoneNumber) {
      // The generated email is predictable, so aliases must share the phone login limit.
      this.phoneRateLimiter.consume(ip, user.phoneNumber);
      if (bcrypt.truncates(password)) return null;
    }
    return this.validatePassword(user, password);
  }

  async validatePhoneUser(phone: string, password: string, ip: string) {
    this.phoneRateLimiter.consume(ip, phone);
    if (bcrypt.truncates(password)) return null;
    return this.validatePassword(await this.usersService.findByCustomerPhone(phone), password);
  }

  private async validatePassword(user: User | null, password: string) {
    if (!user?.password_hash) return null;

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) return null;

    const { password_hash, phoneNumber, ...safeUser } = user;
    return safeUser;
  }

  async checkPhone(phone: string, ip: string) {
    this.phoneRateLimiter.consume(ip, phone);
    const profile = await this.usersService.findCustomerPhoneProfile(phone);
    if (!profile) return { exists: false };

    const displayName = maskName(profile.fullName);
    return displayName ? { exists: true, displayName } : { exists: true };
  }

  async registerPhone(
    phone: string,
    ip: string,
    fullName: string,
    password: string,
    email?: string,
  ) {
    this.phoneRateLimiter.consume(ip, phone);
    const user = await this.usersService.createPhoneCustomer({ phone, fullName, password, email });
    return this.login(user);
  }

  async login(user: TokenSubject) {
    const permissions =
      user.role && user.role.permissions ? user.role.permissions.map((p) => p.code) : [];
    const payload = {
      sub: user.user_id,
      email: user.email,
      role: {
        id: user.role.id,
        name: user.role.name,
      },
      permissions,
      warehouseId: user.warehouseId,
    };

    return {
      access_token: this.jwtService.sign(payload),
    };
  }

  async register(data: RegisterDto) {
    // Giữ hành vi cũ: endpoint legacy chuyển thẳng body sang luồng checkout.
    return this.usersService.createUser(data as unknown as CheckoutDto);
  }
}

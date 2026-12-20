import {
  Controller,
  Post,
  Body,
  BadRequestException,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  UseGuards,
  Get,
  Request,
} from '@nestjs/common';
import type { Request as ExpressRequest } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './login.dto';
import { RegisterDto } from './register.dto';
import { Public } from './public.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PhoneCheckDto, PhoneLoginDto, PhoneRegisterDto } from './dto/phone-auth.dto';
import { normalizeVnPhone } from '../common/normalize-vn-phone';
import type { AuthRequest } from '../common/auth/auth-request';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}
  @Public()
  @Post('login')
  async login(@Body() body: LoginDto, @Request() req: ExpressRequest) {
    const login = (body.email ?? body.username ?? '').trim();
    if (!login) throw new UnauthorizedException('Invalid username or password');
    const phone = normalizeVnPhone(login);
    if (phone) return this.loginWithPhone(phone, body.password, req);

    const user = await this.authService.validateUser(login, body.password, this.clientIp(req));
    if (!user) {
      throw new UnauthorizedException('Invalid username or password');
    }

    return this.authService.login(user);
  }

  @Public()
  @Post('phone/check')
  @HttpCode(HttpStatus.OK)
  async checkPhone(@Body() body: PhoneCheckDto, @Request() req: ExpressRequest) {
    const phone = this.requirePhone(body.phone);
    return this.authService.checkPhone(phone, this.clientIp(req));
  }

  @Public()
  @Post('phone/login')
  @HttpCode(HttpStatus.OK)
  async loginPhone(@Body() body: PhoneLoginDto, @Request() req: ExpressRequest) {
    return this.loginWithPhone(this.requirePhone(body.phone), body.password, req);
  }

  @Public()
  @Post('phone/register')
  async registerPhone(@Body() body: PhoneRegisterDto, @Request() req: ExpressRequest) {
    const phone = this.requirePhone(body.phone);
    return this.authService.registerPhone(
      phone,
      this.clientIp(req),
      body.fullName,
      body.password,
      body.email,
    );
  }

  private requirePhone(input: string) {
    const phone = normalizeVnPhone(input);
    if (!phone) throw new BadRequestException('Số điện thoại không hợp lệ');
    return phone;
  }

  private clientIp(req: ExpressRequest) {
    return req.ip ?? req.socket.remoteAddress ?? '';
  }

  private async loginWithPhone(phone: string, password: string, req: ExpressRequest) {
    const user = await this.authService.validatePhoneUser(phone, password, this.clientIp(req));
    if (!user) throw new UnauthorizedException('Số điện thoại hoặc mật khẩu không đúng');
    return this.authService.login(user);
  }

  @Public()
  @Post('register')
  async register(@Body() body: RegisterDto) {
    const user = await this.authService.register(body);
    return { message: 'User created', user };
  }
  @UseGuards(JwtAuthGuard)
  @Get('/profile')
  getProfile(@Request() req: AuthRequest) {
    return req.user;
  }
}

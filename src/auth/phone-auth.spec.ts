import { jest } from '@jest/globals';
import { ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import type { Request } from 'express';
import type { User } from '../users/entities/user.entity';
import type { UsersService } from '../users/users.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PhoneCheckDto, PhoneRegisterDto } from './dto/phone-auth.dto';
import { IS_PUBLIC_KEY } from './public.decorator';

describe('phone auth endpoints', () => {
  const phone = '0901234567';
  const formattedPhone = '+84 901.234-567';
  const password = 'correct password';
  const request = { ip: '203.0.113.1' } as Request;
  const jwt = new JwtService({ secret: 'test-secret' });
  const principal = {
    user_id: 12,
    email: `phone_${phone}@noemail.local`,
    role: { id: 7, name: 'CUSTOMER', permissions: [{ code: 'order.create' }] },
  } as User;
  const profile = jest.fn<UsersService['findCustomerPhoneProfile']>();
  const phoneUser = jest.fn<UsersService['findByCustomerPhone']>();
  const legacyUser = jest.fn<UsersService['findByLogin']>();
  const create = jest.fn<UsersService['createPhoneCustomer']>();
  let controller: AuthController;

  beforeEach(() => {
    jest.resetAllMocks();
    controller = new AuthController(
      new AuthService(
        {
          findCustomerPhoneProfile: profile,
          findByCustomerPhone: phoneUser,
          findByLogin: legacyUser,
          createPhoneCustomer: create,
        } as unknown as UsersService,
        jwt,
      ),
    );
  });

  it.each(['checkPhone', 'loginPhone', 'registerPhone'] as const)(
    'exposes %s publicly',
    (handler) => {
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, AuthController.prototype[handler])).toBe(true);
    },
  );

  it('checks normalized phone and returns only existence and a masked name', async () => {
    profile.mockResolvedValueOnce({ userId: 12, fullName: 'Nguyễn Văn A' });
    await expect(controller.checkPhone({ phone: formattedPhone }, request)).resolves.toEqual({
      exists: true,
      displayName: 'Ng***n A',
    });
    expect(profile).toHaveBeenCalledWith(phone);
    profile.mockResolvedValueOnce({ userId: 12, fullName: null }).mockResolvedValueOnce(undefined);
    await expect(controller.checkPhone({ phone }, request)).resolves.toEqual({ exists: true });
    await expect(controller.checkPhone({ phone }, request)).resolves.toEqual({ exists: false });
    await expect(controller.checkPhone({ phone: '123' }, request)).rejects.toMatchObject({
      status: 400,
      message: 'Số điện thoại không hợp lệ',
    });
  });

  it('returns the same 401 for a wrong password and an unknown phone', async () => {
    phoneUser.mockResolvedValueOnce({
      ...principal,
      password_hash: await bcrypt.hash(password, 4),
    });
    phoneUser.mockResolvedValueOnce(null);
    for (const attemptedPassword of ['wrong', password]) {
      await expect(
        controller.loginPhone({ phone, password: attemptedPassword }, request),
      ).rejects.toMatchObject({
        status: 401,
        message: 'Số điện thoại hoặc mật khẩu không đúng',
      });
    }
  });

  it('shares the JWT shape across phone login, legacy login and registration', async () => {
    const credential = { ...principal, password_hash: await bcrypt.hash(password, 4) };
    phoneUser.mockResolvedValue(credential);
    legacyUser.mockResolvedValue(credential);
    create.mockResolvedValue(principal);

    const responses = await Promise.all([
      controller.loginPhone({ phone: formattedPhone, password }, request),
      controller.login({ username: formattedPhone, password }, request),
      controller.login({ email: 'user@example.com', password }, request),
      controller.login({ username: 'existing-user', password }, request),
      controller.registerPhone(
        { phone: formattedPhone, fullName: 'Nguyễn Văn A', password },
        request,
      ),
    ]);
    for (const response of responses) {
      expect(Object.keys(response)).toEqual(['access_token']);
      const { iat, ...claims } = jwt.verify(response.access_token);
      expect(claims).toEqual({
        sub: 12,
        email: principal.email,
        role: { id: 7, name: 'CUSTOMER' },
        permissions: ['order.create'],
      });
    }
    expect(phoneUser.mock.calls).toEqual([[phone], [phone]]);
    expect(legacyUser.mock.calls).toEqual([['user@example.com'], ['existing-user']]);
    expect(create).toHaveBeenCalledWith({
      phone,
      fullName: 'Nguyễn Văn A',
      password,
      email: undefined,
    });
  });

  it('shares 10 attempts per IP and normalized phone across routes and aliases for one minute', async () => {
    const time = jest.spyOn(Date, 'now').mockReturnValue(120_000);
    try {
      legacyUser.mockResolvedValue({ ...principal, phoneNumber: phone });
      await controller.checkPhone({ phone: formattedPhone }, request);
      for (let i = 0; i < 9; i += 1) {
        await expect(controller.loginPhone({ phone, password }, request)).rejects.toMatchObject({
          status: 401,
        });
      }
      for (const attempt of [
        () => controller.checkPhone({ phone }, request),
        () => controller.login({ email: formattedPhone, password }, request),
        () => controller.login({ email: principal.email, password }, request),
        () => controller.registerPhone({ phone, fullName: 'Nguyễn Văn A', password }, request),
      ]) {
        await expect(attempt()).rejects.toMatchObject({
          status: 429,
          message: 'Thao tác quá nhanh, vui lòng thử lại sau',
        });
      }
      expect(phoneUser).toHaveBeenCalledTimes(9);
      expect(create).not.toHaveBeenCalled();
      await expect(
        controller.checkPhone({ phone }, { ip: '203.0.113.2' } as Request),
      ).resolves.toEqual({ exists: false });
      await expect(controller.checkPhone({ phone: '0901234568' }, request)).resolves.toEqual({
        exists: false,
      });
      time.mockReturnValue(180_000);
      await expect(controller.checkPhone({ phone }, request)).resolves.toEqual({ exists: false });
    } finally {
      time.mockRestore();
    }
  });

  it('validates the registration DTO with the same pipe settings as the app', async () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true });
    const metadata = { type: 'body', metatype: PhoneRegisterDto } as const;
    const body = {
      phone,
      fullName: ' Nguyễn Văn A ',
      password: '123456',
      email: ' NAME@Example.com ',
    };
    await expect(pipe.transform({ ...body, role: 'ADMIN' }, metadata)).resolves.toEqual({
      ...body,
      fullName: 'Nguyễn Văn A',
      email: 'NAME@Example.com',
    });
    for (const invalid of [
      { fullName: '   ' },
      { fullName: 'a'.repeat(51) },
      { password: '12345' },
      { email: 'bad' },
    ]) {
      await expect(pipe.transform({ ...body, ...invalid }, metadata)).rejects.toMatchObject({
        status: 400,
      });
    }
    await expect(
      pipe.transform({ phone: 901234567 }, { type: 'body', metatype: PhoneCheckDto }),
    ).rejects.toMatchObject({
      status: 400,
      response: { message: ['Số điện thoại không hợp lệ'] },
    });
  });
});

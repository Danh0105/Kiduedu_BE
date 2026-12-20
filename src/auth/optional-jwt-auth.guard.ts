import { ExecutionContext, Injectable } from '@nestjs/common';
import { isAdmin } from 'src/common/auth/ownership';
import type { Request } from 'express';
import { JwtAuthGuard } from './jwt-auth.guard';

@Injectable()
export class OptionalJwtAuthGuard extends JwtAuthGuard {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.headers.authorization) return true;
    return super.canActivate(context);
  }

  /** Token thiếu/hết hạn/sai → coi như khách vãng lai, không chặn checkout. */
  handleRequest<TUser>(_err: unknown, user: TUser): TUser {
    return (user || undefined) as TUser;
  }
}

export interface CheckoutPrincipal {
  sub?: number;
  user_id?: number;
  role?: { name: string };
}

/** Tuỳ chọn checkout theo người gọi: chỉ admin (tạo đơn tay ở trang quản trị) được tự đặt đơn giá. */
export function checkoutOptions(user?: CheckoutPrincipal) {
  return { allowCustomPrice: isAdmin(user) };
}

export function checkoutCustomerId(user?: CheckoutPrincipal) {
  return user?.role?.name === 'CUSTOMER' ? (user.sub ?? user.user_id) : undefined;
}

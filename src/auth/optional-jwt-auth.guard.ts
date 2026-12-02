import { ExecutionContext, Injectable } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

@Injectable()
export class OptionalJwtAuthGuard extends JwtAuthGuard {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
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

export function checkoutCustomerId(user?: CheckoutPrincipal) {
  return user?.role?.name === 'CUSTOMER' ? (user.sub ?? user.user_id) : undefined;
}

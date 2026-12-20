import type { Request } from 'express';
import type { AuthUser } from './ownership';

/** Payload JWT do AuthService ký (xem auth.service.ts). */
export interface JwtPayload {
  sub: number | string;
  email?: string;
  role?: { id?: number; name?: string } | string | null;
  permissions?: string[];
  warehouseId?: number | null;
}

/** request.user do JwtStrategy.validate trả về. */
export interface RequestUser extends AuthUser {
  email?: string;
  warehouseId?: number | null;
}

/** Request đã qua JwtAuthGuard. Dùng cho `@Req()` ở route có JwtAuthGuard. */
export interface AuthRequest extends Request {
  user: RequestUser;
}

/** Request có thể chưa đăng nhập (OptionalJwt / route công khai). */
export interface MaybeAuthRequest extends Request {
  user?: RequestUser;
}

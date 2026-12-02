import { ForbiddenException } from '@nestjs/common';

/** Tên role được coi là admin (so sánh không phân biệt hoa thường). */
export const ADMIN_ROLE_NAMES = ['admin', 'superadmin', 'super_admin'];

/** request.user do JwtStrategy dựng: { user_id, role: { id, name }, permissions } */
export interface AuthUser {
  user_id?: number | string;
  role?: { id?: number; name?: string } | string | null;
  permissions?: string[];
}

export function isAdmin(user: AuthUser | null | undefined): boolean {
  const role = user?.role;
  const name = typeof role === 'string' ? role : role?.name;
  return ADMIN_ROLE_NAMES.includes(String(name ?? '').toLowerCase());
}

/** Role chủ cửa hàng (store.kidoedu.edu.vn): chỉ thấy / sửa / xoá sản phẩm mình tạo. */
export const STORE_ROLE_NAMES = ['store'];

export function isStoreOwner(user: AuthUser | null | undefined): boolean {
  const role = user?.role;
  const name = typeof role === 'string' ? role : role?.name;
  return STORE_ROLE_NAMES.includes(String(name ?? '').toLowerCase());
}

export function actorId(user: AuthUser | null | undefined): number | null {
  const id = Number(user?.user_id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Quy tắc mặc định: chỉ admin hoặc người tạo bản ghi được sửa/xoá. Bản ghi không rõ người tạo → chỉ admin. */
export function assertOwnerOrAdmin(
  user: AuthUser | null | undefined,
  ownerId: number | string | null | undefined,
  what = 'bản ghi này',
): void {
  if (isAdmin(user)) return;
  const me = actorId(user);
  if (me != null && ownerId != null && Number(ownerId) === me) return;
  throw new ForbiddenException(`Chỉ admin hoặc người tạo mới được thao tác ${what}`);
}

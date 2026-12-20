import { ForbiddenException } from '@nestjs/common';
import { actorId, assertOwnerOrAdmin, isAdmin, isStoreOwner, type AuthUser } from './ownership';

const admin = { user_id: 1, role: { id: 1, name: 'Admin' } } as AuthUser;
const staff = { user_id: 7, role: { id: 3, name: 'staff' } } as AuthUser;

describe('ownership', () => {
  it('detects admin case-insensitively', () => {
    expect(isAdmin(admin)).toBe(true);
    expect(isAdmin(staff)).toBe(false);
    expect(isAdmin(null)).toBe(false);
  });
  it('admin or creator passes, others are forbidden', () => {
    expect(() => assertOwnerOrAdmin(admin, 99, 'x')).not.toThrow();
    expect(() => assertOwnerOrAdmin(staff, 7, 'x')).not.toThrow();
    expect(() => assertOwnerOrAdmin(staff, '7', 'x')).not.toThrow();
    expect(() => assertOwnerOrAdmin(staff, 8, 'x')).toThrow(ForbiddenException);
    expect(() => assertOwnerOrAdmin(staff, null, 'x')).toThrow(ForbiddenException);
    expect(() => assertOwnerOrAdmin(undefined, 7, 'x')).toThrow(ForbiddenException);
  });
  it('actorId', () => {
    expect(actorId(staff)).toBe(7);
    expect(actorId(null)).toBeNull();
  });

  it('detects store owner role case-insensitively', () => {
    expect(isStoreOwner({ user_id: 9, role: { id: 5, name: 'STORE' } })).toBe(true);
    expect(isStoreOwner(staff)).toBe(false);
    expect(isStoreOwner(admin)).toBe(false);
    expect(isStoreOwner(null)).toBe(false);
  });
});

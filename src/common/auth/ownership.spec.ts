import { ForbiddenException } from '@nestjs/common';
import { actorId, assertOwnerOrAdmin, isAdmin } from './ownership';

const admin = { user_id: 1, role: { id: 1, name: 'Admin' } } as any;
const staff = { user_id: 7, role: { id: 3, name: 'staff' } } as any;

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
});

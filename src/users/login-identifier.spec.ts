import { isEmailLogin } from './users.service';

describe('isEmailLogin', () => {
  it('email khi có @, ngược lại là username', () => {
    expect(isEmailLogin('store@kidoedu.edu.vn')).toBe(true);
    expect(isEmailLogin('store')).toBe(false);
    expect(isEmailLogin('nguyen-danh')).toBe(false);
  });
});

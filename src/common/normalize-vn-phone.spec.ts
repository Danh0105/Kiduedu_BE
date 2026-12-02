import { normalizeVnPhone } from './normalize-vn-phone';

describe('normalizeVnPhone', () => {
  it.each([
    [' 090.123-45 67 ', '0901234567'],
    ['+84 901.234-567', '0901234567'],
    ['84901234567', '0901234567'],
    ['0312345678', '0312345678'],
    ['0512345678', '0512345678'],
    ['0712345678', '0712345678'],
    ['0812345678', '0812345678'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeVnPhone(input)).toBe(expected);
  });

  it.each([
    '',
    '0212345678',
    '090123456',
    '09012345678',
    '+840901234567',
    '090/1234567',
    '090123456A',
    901234567,
    null,
  ])('rejects %s', (input) => expect(normalizeVnPhone(input)).toBeNull());
});

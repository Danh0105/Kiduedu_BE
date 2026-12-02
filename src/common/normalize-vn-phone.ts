export function normalizeVnPhone(input: unknown): string | null {
  if (typeof input !== 'string') return null;

  const compact = input.replace(/[\s.\-]/g, '');
  const local = compact.replace(/^\+?84(?=\d{9}$)/, '0');
  return /^0[35789]\d{8}$/.test(local) ? local : null;
}

/** Che tên khi trả cho người chưa đăng nhập: "Nguyễn Văn An" → "Ng***n A". */
export function maskName(fullName: string | null | undefined): string | null {
  const words = fullName?.trim().split(/\s+/).filter(Boolean);
  if (!words?.length) return null;

  const first = Array.from(words[0]);
  const prefix = first.slice(0, first.length >= 5 ? 2 : 1).join('');
  const suffix = first.length >= 4 ? first[first.length - 1] : '';
  const initial = words.length > 1 ? ` ${Array.from(words[words.length - 1])[0]}` : '';
  return `${prefix}***${suffix}${initial}`;
}

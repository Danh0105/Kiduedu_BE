import { basename, join } from 'path';

/**
 * Chuẩn hoá đường dẫn file upload về public path dạng `/...`.
 * - Bỏ escape backslash của Windows (`\/uploads` -> `/uploads`)
 * - Bỏ prefix `/uploads` (khai báo chung prefix tĩnh `/uploads` trong main.ts)
 */
export function toPublicPath(p: string): string {
  if (!p) return p;
  let s = p.replace(/\\/g, '');
  if (s.startsWith('/uploads')) {
    s = s.slice('/uploads'.length) || '/';
  }
  return s.startsWith('/') ? s : `/${s}`;
}

/**
 * Chuyển public path `/slider/...` về đường dẫn tuyệt đối trên đĩa
 * (chỉ lấy basename để chống path traversal).
 */
export function toAbsoluteUploadPath(root: string, publicPath: string): string {
  return join(root, basename(publicPath || ''));
}

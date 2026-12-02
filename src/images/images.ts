import { EntityManager, In } from 'typeorm';
import { Image } from './image.entity';

/** Ảnh trả cho client: giữ các trường FE cũ dùng (imageId, imageUrl, isPrimary, sortOrder). sortOrder theo id; isPrimary mặc định ảnh đầu, chủ sở hữu có cột ảnh đại diện thì ghi đè. */
export interface ImageView extends Image {
  imageId: number;
  /** = url (tên trường cũ FE đang đọc). */
  imageUrl: string;
  isPrimary: boolean;
  sortOrder: number;
}

export function toViews(images: Image[]): ImageView[] {
  return [...images]
    .sort((a, b) => a.id - b.id)
    .map((img, i) => ({
      ...img,
      imageId: img.id,
      imageUrl: img.url,
      isPrimary: i === 0,
      sortOrder: i,
    }));
}

/** Ảnh đang dùng (status = USE) của các bản ghi refIds trong bảng refTable, đã sắp theo id. */
export async function loadImages(
  m: EntityManager,
  refTable: string,
  refIds: number[],
): Promise<Map<number, ImageView[]>> {
  const out = new Map<number, ImageView[]>();
  const ids = [...new Set(refIds.filter((id) => Number.isInteger(id)))];
  if (!ids.length) return out;
  const rows = await m.find(Image, {
    where: { refTable, refId: In(ids), status: 'USE' },
    order: { id: 'ASC' },
  });
  for (const id of ids) out.set(id, toViews(rows.filter((r) => r.refId === id)));
  return out;
}

/** Thêm ảnh (status USE) vào cuối danh sách của bản ghi. */
export async function addImages(
  m: EntityManager,
  refTable: string,
  refId: number,
  urls: string[],
  actor: number | null,
): Promise<void> {
  for (const url of urls)
    await m.save(
      m.create(Image, {
        refTable,
        refId,
        url,
        status: 'USE',
        createdBy: actor,
        updatedBy: actor,
      }),
    );
}

/** Xoá mềm: chuyển status = DELETE. imageIds bỏ trống = mọi ảnh đang dùng của bản ghi. */
export async function deleteImages(
  m: EntityManager,
  refTable: string,
  refId: number,
  actor: number | null,
  imageIds?: number[],
): Promise<void> {
  if (imageIds && !imageIds.length) return;
  await m.update(
    Image,
    { refTable, refId, status: 'USE', ...(imageIds ? { id: In(imageIds) } : {}) },
    { status: 'DELETE', updatedBy: actor },
  );
}

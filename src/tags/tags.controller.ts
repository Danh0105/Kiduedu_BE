import { Controller, Get, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Thư viện tag Highlight (gợi ý khi gắn tag cho sản phẩm). Đọc công khai; tag mới được tạo khi lưu sản phẩm. */
@Controller('tags')
export class TagsController {
  constructor(private readonly ds: DataSource) {}

  @Get()
  async list(@Query('q') q?: string) {
    const keyword = String(q ?? '').trim();
    const rows: { id: number; name: string; product_count: string }[] = await this.ds.query(
      `SELECT t.id, t.name, count(pt.product_id) AS product_count
         FROM tags t LEFT JOIN product_tags pt ON pt.tag_id = t.id
        WHERE t.status = 1 AND ($1 = '' OR t.name ILIKE '%' || $1 || '%')
        GROUP BY t.id
        ORDER BY count(pt.product_id) DESC, t.name
        LIMIT 200`,
      [keyword],
    );
    return rows.map((r) => ({ id: r.id, name: r.name, productCount: Number(r.product_count) }));
  }
}

// src/search/search.service.ts
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

/** Một dòng kết quả tìm kiếm (baseProductSelect; rank khi tìm toàn văn). */
export interface SearchProductRow {
  productId: number;
  productName: string;
  basePrice: string | null;
  promoPrice: string | null;
  shortDescription: string | null;
  imageUrl: string | null;
  categoryId: number | null;
  categoryName: string | null;
  createdAt: Date;
  rank?: number;
}
interface CountRow {
  count: number;
}

@Injectable()
export class SearchService {
  constructor(private readonly ds: DataSource) {}

  private searchVecExists?: boolean;

  // ============================================================
  // CHECK search_vec column exists
  // ============================================================
  private async ensureSearchVecExists(): Promise<boolean> {
    if (this.searchVecExists === undefined) {
      const r: { ok: boolean }[] = await this.ds.query(`
        SELECT EXISTS(
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name   = 'products'
            AND column_name  = 'search_vec'
        ) AS ok;
      `);

      this.searchVecExists = Boolean(r?.[0]?.ok);
    }
    return this.searchVecExists;
  }

  // ============================================================
  // Inline tsvector generation if search_vec column is missing
  // ============================================================
  private inlineSearchVec(alias = 'p'): string {
    return `
      setweight(to_tsvector('simple', public.unaccent_imm(coalesce(${alias}.product_name,''))), 'A') ||
      setweight(
        to_tsvector('simple',
          public.unaccent_imm(regexp_replace(coalesce(${alias}.short_description,''), '<[^>]+>', ' ', 'g'))
        ), 'B'
      ) ||
      setweight(
        to_tsvector('simple',
          public.unaccent_imm(regexp_replace(coalesce(${alias}.long_description,''), '<[^>]+>', ' ', 'g'))
        ), 'C'
      )
    `;
  }

  // ============================================================
  // BASE PRODUCT SELECT
  // ============================================================
  private baseProductSelect(): string {
    return `
    p.product_id AS "productId",
    p.product_name AS "productName",

    /* ================= BASE PRICE ================= */
    (
      SELECT pvpr.price
      FROM public.product_detail_prices pvpr
      JOIN public.product_details pv ON pv.product_detail_id = pvpr.product_detail_id
      WHERE pv.product_id = p.product_id
        AND pvpr.price_type = 'base'
        AND pvpr.start_at <= NOW()
        AND (pvpr.end_at IS NULL OR pvpr.end_at >= NOW())
      ORDER BY pvpr.start_at DESC
      LIMIT 1
    ) AS "basePrice",

    /* ================= PROMO PRICE ================= */
    (
      SELECT pvpr.price
      FROM public.product_detail_prices pvpr
      JOIN public.product_details pv ON pv.product_detail_id = pvpr.product_detail_id
      WHERE pv.product_id = p.product_id
        AND pvpr.price_type = 'promo'
        AND pvpr.start_at <= NOW()
        AND (pvpr.end_at IS NULL OR pvpr.end_at >= NOW())
      ORDER BY pvpr.start_at DESC
      LIMIT 1
    ) AS "promoPrice",

    NULLIF(
      BTRIM(REGEXP_REPLACE(COALESCE(p.short_description, ''), '<[^>]+>', ' ', 'g')),
    '') AS "shortDescription",

    img.image_url AS "imageUrl",
    p.category_id AS "categoryId",
    c.category_name AS "categoryName",
    p.created_at AS "createdAt"
  `;
  }

  // ============================================================
  // IMAGE JOIN
  // ============================================================
  private baseImageJoin(): string {
    return `
      LEFT JOIN LATERAL (
        SELECT COALESCE(
          p.image,
          (SELECT im.url FROM public.images im
            WHERE im.ref_table = 'products' AND im.ref_id = p.product_id AND im.status = 'USE'
            ORDER BY im.id ASC LIMIT 1)
        ) AS image_url
      ) AS img ON TRUE
    `;
  }

  // ============================================================
  // CATEGORY TREE (recursive)
  // ============================================================
  private categoryTree(): string {
    return `
      WITH RECURSIVE cat_tree AS (
        SELECT $1::int AS id
        UNION ALL
        SELECT c.category_id
        FROM public.categories c
        JOIN cat_tree t ON c.parent_category_id = t.id
      )
    `;
  }

  // ============================================================
  // PUBLIC SEARCH METHOD
  // ============================================================
  async searchProducts(q: string, page = 1, limit = 10, categoryId?: number | null) {
    const term = (q ?? '').trim();
    const offset = Math.max(0, (page - 1) * limit);

    // ============================================================
    // NO SEARCH WORD + NO CATEGORY → RETURN EMPTY
    // ============================================================
    if (!term && categoryId == null) {
      return { items: [], pagination: { page, limit, total: 0, pages: 0 } };
    }

    // ============================================================
    // ONLY CATEGORY FILTER (no keyword)
    // ============================================================
    if (!term && categoryId != null) {
      const sql = `
        ${this.categoryTree()}
        SELECT
          ${this.baseProductSelect()}
        FROM public.products p
        LEFT JOIN public.categories c ON c.category_id = p.category_id
        ${this.baseImageJoin()}
        WHERE p.category_id IN (SELECT id FROM cat_tree)
        ORDER BY p.product_id DESC
        LIMIT $2 OFFSET $3;
      `;

      const items: SearchProductRow[] = await this.ds.query(sql, [categoryId, limit, offset]);

      const totalRes: CountRow[] = await this.ds.query(
        `
          ${this.categoryTree()}
          SELECT COUNT(*)::int AS count
          FROM public.products p
          WHERE p.category_id IN (SELECT id FROM cat_tree);
        `,
        [categoryId],
      );

      const total: number = totalRes?.[0]?.count ?? 0;
      return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
    }

    // ============================================================
    // FULL-TEXT SEARCH
    // ============================================================
    const hasVec = await this.ensureSearchVecExists();
    const sv = hasVec ? 'p.search_vec' : this.inlineSearchVec('p');

    const withCatTree =
      categoryId != null
        ? `
          WITH RECURSIVE cat_tree AS (
            SELECT $4::int AS id
            UNION ALL
            SELECT c.category_id
            FROM public.categories c
            JOIN cat_tree t ON c.parent_category_id = t.id
          ), q AS (
            SELECT public.unaccent_imm($1) AS uq,
                   websearch_to_tsquery('simple', public.unaccent_imm($1)) AS tsq
          )
        `
        : `
          WITH q AS (
            SELECT public.unaccent_imm($1) AS uq,
                   websearch_to_tsquery('simple', public.unaccent_imm($1)) AS tsq
          )
        `;

    const whereCat = categoryId != null ? `AND p.category_id IN (SELECT id FROM cat_tree)` : ``;

    const params = categoryId != null ? [term, limit, offset, categoryId] : [term, limit, offset];

    // ============================================================
    // SEARCH ITEMS
    // ============================================================
    const items: SearchProductRow[] = await this.ds.query(
      `
      ${withCatTree}
      SELECT
        ${this.baseProductSelect()},
        ts_rank_cd(${sv}, q.tsq, 32) AS rank
      FROM public.products p
      LEFT JOIN public.categories c ON c.category_id = p.category_id
      CROSS JOIN q
      ${this.baseImageJoin()}
      WHERE
        (${sv} @@ q.tsq OR public.unaccent_imm(p.product_name) ILIKE ('%' || q.uq || '%'))
        ${whereCat}
      ORDER BY rank DESC NULLS LAST, p.product_id DESC
      LIMIT $2 OFFSET $3;
      `,
      params,
    );

    // ============================================================
    // TOTAL COUNT
    // ============================================================
    const countParams = categoryId != null ? [term, categoryId] : [term];

    const totalRes: CountRow[] = await this.ds.query(
      `
      WITH q AS (
        SELECT public.unaccent_imm($1) AS uq,
               websearch_to_tsquery('simple', public.unaccent_imm($1)) AS tsq
      )
      SELECT COUNT(*)::int AS count
      FROM public.products p
      LEFT JOIN public.categories c ON c.category_id = p.category_id,
      q
      WHERE
        (${sv} @@ q.tsq OR public.unaccent_imm(p.product_name) ILIKE ('%' || q.uq || '%'))
        ${whereCat};
      `,
      countParams,
    );

    const total: number = totalRes?.[0]?.count ?? 0;

    return {
      items,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }
}

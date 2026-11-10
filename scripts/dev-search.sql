CREATE EXTENSION IF NOT EXISTS unaccent;
      CREATE EXTENSION IF NOT EXISTS pg_trgm;

      -- Wrapper IMMUTABLE cho unaccent (chốt dictionary theo schema public)
      CREATE OR REPLACE FUNCTION public.unaccent_imm(text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE
      PARALLEL SAFE
      AS $$
        SELECT unaccent('public.unaccent'::regdictionary, $1)
      $$;
ALTER TABLE public.products
      ADD COLUMN IF NOT EXISTS search_vec tsvector;

      CREATE OR REPLACE FUNCTION public.products_search_vec_update()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        NEW.search_vec :=
          setweight(to_tsvector('simple', public.unaccent_imm(coalesce(NEW.product_name,''))), 'A')
          ||
          setweight(
            to_tsvector('simple',
              public.unaccent_imm(regexp_replace(coalesce(NEW.short_description,''), '<[^>]+>', ' ', 'g'))
            ),
            'B'
          )
          ||
          setweight(
            to_tsvector('simple',
              public.unaccent_imm(regexp_replace(coalesce(NEW.long_description,''), '<[^>]+>', ' ', 'g'))
            ),
            'C'
          );
        RETURN NEW;
      END
      $$;

      DROP TRIGGER IF EXISTS trg_products_search_vec_update ON public.products;
      CREATE TRIGGER trg_products_search_vec_update
      BEFORE INSERT OR UPDATE ON public.products
      FOR EACH ROW EXECUTE FUNCTION public.products_search_vec_update();
UPDATE public.products SET product_id = product_id;
CREATE INDEX IF NOT EXISTS idx_products_search_vec
        ON public.products USING GIN (search_vec);

      -- functional index + operator class cần 2 lớp ngoặc ((expr) gin_trgm_ops)
      DROP INDEX IF EXISTS idx_products_name_trgm;
      CREATE INDEX idx_products_name_trgm
        ON public.products USING GIN ((public.unaccent_imm(product_name)) gin_trgm_ops);

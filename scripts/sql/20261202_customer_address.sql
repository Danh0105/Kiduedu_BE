-- Chạy bằng role kidoedu_owner, sau 20261202_audit_columns.sql.
BEGIN;

DO $$
BEGIN
  -- Backfill một lần để khi chạy lại, các địa chỉ khách đã sửa hoặc xoá không xuất hiện lại.
  IF to_regclass('public.customer_address') IS NOT NULL THEN
    RETURN;
  END IF;

  CREATE TABLE public.customer_address (
    id serial PRIMARY KEY,
    user_id int NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    label varchar(50),
    full_name varchar(100) NOT NULL,
    phone_number varchar(20) NOT NULL,
    street varchar(255) NOT NULL,
    ward varchar(100) NOT NULL,
    district varchar(100) NOT NULL,
    city varchar(100) NOT NULL,
    is_default boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by int,
    updated_by int
  );

  WITH ranked AS (
    SELECT a.*,
      ROW_NUMBER() OVER (location ORDER BY a.created_at DESC NULLS LAST, a.address_id DESC) AS location_rank,
      FIRST_VALUE(a.address_id) OVER (
        location ORDER BY (a.is_default IS TRUE) DESC, a.created_at DESC NULLS LAST, a.address_id DESC
      ) AS preferred_id
    FROM public.addresses a
    JOIN public.users u ON u.user_id = a."userUserId"
    JOIN public.roles r ON r.id = u.role_id AND r.name = 'CUSTOMER'
    WINDOW location AS (
      PARTITION BY a."userUserId", lower(trim(a.street)), lower(trim(a.ward)),
        lower(trim(a.district)), lower(trim(a.city))
    )
  ), deduplicated AS (
    SELECT a.*, ROW_NUMBER() OVER (
      PARTITION BY a."userUserId"
      ORDER BY (p.is_default IS TRUE) DESC, p.created_at DESC NULLS LAST, p.address_id DESC
    ) AS default_rank
    FROM ranked a
    JOIN public.addresses p ON p.address_id = a.preferred_id
    WHERE a.location_rank = 1
  )
  INSERT INTO public.customer_address (
    user_id, full_name, phone_number, street, ward, district, city, is_default,
    created_at, updated_at, created_by, updated_by
  )
  SELECT "userUserId", full_name, phone_number, street, ward, district, city, default_rank = 1,
    COALESCE(created_at, now()), COALESCE(updated_at, created_at, now()), created_by, updated_by
  FROM deduplicated
  ORDER BY created_at ASC NULLS FIRST, address_id ASC;
END $$;

CREATE INDEX IF NOT EXISTS customer_address_user_id_idx ON public.customer_address (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS customer_address_default_user_id_idx
  ON public.customer_address (user_id) WHERE is_default;

COMMIT;

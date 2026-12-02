-- Số phiếu kho NK/XK/CK + yyyyMMdd + 4 số (đếm lại mỗi ngày) và lý do / tham chiếu / diễn giải. Chạy lại được.
BEGIN;
CREATE TABLE IF NOT EXISTS public.inventory_document_sequences (
  prefix     varchar(8)  NOT NULL,
  seq_date   date        NOT NULL,
  last_no    integer     NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (prefix, seq_date)
);

ALTER TABLE public.inventory_receipts  ADD COLUMN IF NOT EXISTS reason_code    varchar(32);
ALTER TABLE public.inventory_receipts  ADD COLUMN IF NOT EXISTS reference_type varchar(32);
ALTER TABLE public.inventory_issues    ADD COLUMN IF NOT EXISTS reason_code    varchar(32);
ALTER TABLE public.inventory_issues    ADD COLUMN IF NOT EXISTS reference_type varchar(32);
ALTER TABLE public.inventory_transfers ADD COLUMN IF NOT EXISTS reference_type varchar(32);
ALTER TABLE public.inventory_transfers ADD COLUMN IF NOT EXISTS reference_no   varchar(100);
COMMIT;

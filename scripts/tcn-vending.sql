CREATE TABLE public.tcn_vending_orders (
  id integer PRIMARY KEY CHECK (id > 0),
  source text NOT NULL DEFAULT 'TCN_VENDING' CHECK (source = 'TCN_VENDING'),
  external_order_id varchar(16) NOT NULL UNIQUE,
  device_id varchar(64) NOT NULL,
  product_code varchar(64) NOT NULL,
  quantity integer NOT NULL CHECK (quantity = 1),
  amount bigint NOT NULL CHECK (amount > 0),
  cust_code text NOT NULL UNIQUE,
  payment_status text NOT NULL DEFAULT 'Pending',
  bank_trans_id varchar(50) UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  CHECK ((payment_status = 'Pending' AND bank_trans_id IS NULL AND paid_at IS NULL) OR
         (payment_status = 'Paid' AND bank_trans_id IS NOT NULL AND paid_at IS NOT NULL))
);

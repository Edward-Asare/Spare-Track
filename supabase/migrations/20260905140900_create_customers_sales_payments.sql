-- SpareTrack: customers, sales, and payments
--
-- Customer records exist only for credit: partial payment or pay-later.
-- Fully paid cash sales MUST have customer_id NULL and must not create a customer.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.normalize_customer()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.name := btrim(NEW.name);
  NEW.phone := nullif(btrim(NEW.phone), '');
  RETURN NEW;
END;
$$;

-- Derives outstanding_amount and payment_status from the paid/total amounts.
-- Does NOT clear customer_id when a credit sale is later paid in full.
CREATE OR REPLACE FUNCTION public.normalize_sale_financials()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.item_name := btrim(NEW.item_name);
  NEW.outstanding_amount := NEW.total_price - NEW.amount_paid;

  IF NEW.amount_paid = NEW.total_price THEN
    NEW.payment_status := 'paid';
  ELSIF NEW.amount_paid = 0 THEN
    NEW.payment_status := 'unpaid';
  ELSE
    NEW.payment_status := 'partial';
  END IF;

  RETURN NEW;
END;
$$;

-- customers.user_id, sales.user_id, and payments.user_id must stay aligned
-- with the related customer/sale rows.
CREATE OR REPLACE FUNCTION public.enforce_same_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_TABLE_NAME = 'sales' AND NEW.customer_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.customers AS c
      WHERE c.id = NEW.customer_id
        AND c.user_id = NEW.user_id
    ) THEN
      RAISE EXCEPTION 'sales.customer_id must belong to the same user'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'payments' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.customers AS c
      WHERE c.id = NEW.customer_id
        AND c.user_id = NEW.user_id
    ) THEN
      RAISE EXCEPTION 'payments.customer_id must belong to the same user'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.sale_id IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = NEW.sale_id
        AND s.user_id = NEW.user_id
        AND s.customer_id = NEW.customer_id
    ) THEN
      RAISE EXCEPTION 'payments.sale_id must belong to the same user and customer'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Reuse an existing customer for this user (same name + phone) instead of
-- inserting a duplicate. Call from the app when recording credit sales only.
CREATE OR REPLACE FUNCTION public.find_or_create_customer(
  p_name text,
  p_phone text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_id uuid;
  v_name text := btrim(p_name);
  v_phone text := nullif(btrim(p_phone), '');
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  IF v_name IS NULL OR v_name = '' THEN
    RAISE EXCEPTION 'Customer name is required for credit sales'
      USING ERRCODE = '23514';
  END IF;

  SELECT c.id
  INTO v_id
  FROM public.customers AS c
  WHERE c.user_id = v_user_id
    AND lower(c.name) = lower(v_name)
    AND coalesce(c.phone, '') = coalesce(v_phone, '')
  ORDER BY c.created_at
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  BEGIN
    INSERT INTO public.customers (user_id, name, phone)
    VALUES (v_user_id, v_name, v_phone)
    RETURNING id INTO v_id;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT c.id
      INTO v_id
      FROM public.customers AS c
      WHERE c.user_id = v_user_id
        AND lower(c.name) = lower(v_name)
        AND coalesce(c.phone, '') = coalesce(v_phone, '')
      ORDER BY c.created_at
      LIMIT 1;
  END;

  RETURN v_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- TABLE 1: customers
-- Credit/debt customers only. Never create a row for a fully paid cash sale.
-- ---------------------------------------------------------------------------

CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_name_required CHECK (btrim(name) <> '')
);

COMMENT ON TABLE public.customers IS
  'Customers with credit/debt. Do not insert a row for fully paid cash sales.';

CREATE TRIGGER customers_normalize
  BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_customer();

CREATE TRIGGER customers_set_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- TABLE 2: sales
-- customer_id is NULL for fully paid cash sales; required for credit sales.
-- ---------------------------------------------------------------------------

CREATE TABLE public.sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers (id) ON DELETE RESTRICT,
  item_name text NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(12, 2) NOT NULL,
  total_price numeric(12, 2) NOT NULL,
  amount_paid numeric(12, 2) NOT NULL DEFAULT 0,
  outstanding_amount numeric(12, 2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL,
  sale_date date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_item_name_required CHECK (btrim(item_name) <> ''),
  CONSTRAINT sales_quantity_positive CHECK (quantity > 0),
  CONSTRAINT sales_unit_price_non_negative CHECK (unit_price >= 0),
  CONSTRAINT sales_total_price_non_negative CHECK (total_price >= 0),
  CONSTRAINT sales_amount_paid_non_negative CHECK (amount_paid >= 0),
  CONSTRAINT sales_amount_paid_not_above_total CHECK (amount_paid <= total_price),
  CONSTRAINT sales_outstanding_non_negative CHECK (outstanding_amount >= 0),
  CONSTRAINT sales_outstanding_matches_balance CHECK (
    outstanding_amount = total_price - amount_paid
  ),
  CONSTRAINT sales_total_matches_qty_price CHECK (
    total_price = round(quantity * unit_price, 2)
  ),
  CONSTRAINT sales_payment_status_values CHECK (
    payment_status IN ('paid', 'partial', 'unpaid')
  ),
  CONSTRAINT sales_payment_status_matches_amounts CHECK (
    (payment_status = 'paid' AND amount_paid = total_price AND outstanding_amount = 0)
    OR (
      payment_status = 'partial'
      AND amount_paid > 0
      AND amount_paid < total_price
    )
    OR (
      payment_status = 'unpaid'
      AND amount_paid = 0
      AND outstanding_amount = total_price
      AND total_price > 0
    )
  ),
  -- Cash: paid + customer_id NULL.
  -- Credit (partial/unpaid) requires a customer.
  -- A credit sale that is later paid in full keeps customer_id.
  CONSTRAINT sales_customer_required_for_credit CHECK (
    customer_id IS NOT NULL OR payment_status = 'paid'
  )
);

COMMENT ON TABLE public.sales IS
  'Shop sales. Fully paid cash sales have customer_id NULL. Partial and unpaid sales require a customer.';

COMMENT ON COLUMN public.sales.customer_id IS
  'NULL for fully paid cash sales. Required for partial and unpaid (credit) sales.';

COMMENT ON COLUMN public.sales.payment_status IS
  'Exactly one of: paid, partial, unpaid.';

CREATE TRIGGER sales_normalize_financials
  BEFORE INSERT OR UPDATE ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_sale_financials();

CREATE TRIGGER sales_enforce_same_owner
  BEFORE INSERT OR UPDATE ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_same_owner();

CREATE TRIGGER sales_set_updated_at
  BEFORE UPDATE ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- TABLE 3: payments
-- Money received later toward outstanding credit. Always tied to a customer.
-- ---------------------------------------------------------------------------

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers (id) ON DELETE RESTRICT,
  sale_id uuid REFERENCES public.sales (id) ON DELETE SET NULL,
  amount numeric(12, 2) NOT NULL,
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_amount_positive CHECK (amount > 0)
);

COMMENT ON TABLE public.payments IS
  'Later payments toward outstanding credit. Never used for fully paid cash sales.';

CREATE TRIGGER payments_enforce_same_owner
  BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_same_owner();

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX customers_user_id_idx ON public.customers (user_id);
CREATE INDEX customers_user_id_name_idx ON public.customers (user_id, lower(name));

-- Same name + phone for one user should be reused, not duplicated.
-- Two people with the same name and no phone are still allowed (phone is optional).
CREATE UNIQUE INDEX customers_user_name_phone_unique
  ON public.customers (user_id, lower(name), phone)
  WHERE phone IS NOT NULL;

CREATE INDEX sales_user_id_idx ON public.sales (user_id);
CREATE INDEX sales_customer_id_idx ON public.sales (customer_id)
  WHERE customer_id IS NOT NULL;
CREATE INDEX sales_sale_date_idx ON public.sales (sale_date);
CREATE INDEX sales_payment_status_idx ON public.sales (payment_status);
CREATE INDEX sales_user_id_sale_date_idx ON public.sales (user_id, sale_date);
CREATE INDEX sales_user_id_payment_status_idx ON public.sales (user_id, payment_status);

CREATE INDEX payments_user_id_idx ON public.payments (user_id);
CREATE INDEX payments_customer_id_idx ON public.payments (customer_id);
CREATE INDEX payments_sale_id_idx ON public.payments (sale_id)
  WHERE sale_id IS NOT NULL;
CREATE INDEX payments_payment_date_idx ON public.payments (payment_date);

-- ---------------------------------------------------------------------------
-- Privileges: authenticated users only. Never expose these tables to anon.
-- Do not use the service-role key in the frontend.
-- ---------------------------------------------------------------------------

REVOKE ALL ON TABLE public.customers FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.sales FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.customers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payments TO authenticated;

GRANT ALL ON TABLE public.customers TO service_role;
GRANT ALL ON TABLE public.sales TO service_role;
GRANT ALL ON TABLE public.payments TO service_role;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.normalize_customer() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.normalize_sale_financials() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_same_owner() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.find_or_create_customer(text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.set_updated_at() TO authenticated;
GRANT EXECUTE ON FUNCTION public.normalize_customer() TO authenticated;
GRANT EXECUTE ON FUNCTION public.normalize_sale_financials() TO authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_same_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION public.find_or_create_customer(text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- Users can only read and write their own rows. RLS stays enabled.
-- ---------------------------------------------------------------------------

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.customers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.sales FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payments FORCE ROW LEVEL SECURITY;

-- customers
CREATE POLICY customers_select_own
  ON public.customers
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY customers_insert_own
  ON public.customers
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY customers_update_own
  ON public.customers
  FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY customers_delete_own
  ON public.customers
  FOR DELETE
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- sales
CREATE POLICY sales_select_own
  ON public.sales
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY sales_insert_own
  ON public.sales
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (
      customer_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.customers AS c
        WHERE c.id = customer_id
          AND c.user_id = (SELECT auth.uid())
      )
    )
  );

CREATE POLICY sales_update_own
  ON public.sales
  FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (
      customer_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.customers AS c
        WHERE c.id = customer_id
          AND c.user_id = (SELECT auth.uid())
      )
    )
  );

CREATE POLICY sales_delete_own
  ON public.sales
  FOR DELETE
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- payments
CREATE POLICY payments_select_own
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY payments_insert_own
  ON public.payments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.customers AS c
      WHERE c.id = customer_id
        AND c.user_id = (SELECT auth.uid())
    )
    AND (
      sale_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.sales AS s
        WHERE s.id = sale_id
          AND s.user_id = (SELECT auth.uid())
          AND s.customer_id = customer_id
      )
    )
  );

CREATE POLICY payments_update_own
  ON public.payments
  FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.customers AS c
      WHERE c.id = customer_id
        AND c.user_id = (SELECT auth.uid())
    )
    AND (
      sale_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.sales AS s
        WHERE s.id = sale_id
          AND s.user_id = (SELECT auth.uid())
          AND s.customer_id = customer_id
      )
    )
  );

CREATE POLICY payments_delete_own
  ON public.payments
  FOR DELETE
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

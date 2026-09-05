-- Security hardening: never trust client-supplied user_id, keep payments
-- aligned with sales, and prevent sale edits from desyncing balances.
-- RLS stays enabled and forced on customers, sales, and payments.

-- ---------------------------------------------------------------------------
-- Stamp ownership from the JWT. Authenticated writes ignore frontend user_id.
-- Service-role writes with no JWT may still set user_id explicitly.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.assign_row_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.user_id := auth.uid();
  ELSIF NEW.user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER customers_assign_owner
  BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.assign_row_owner();

CREATE TRIGGER sales_assign_owner
  BEFORE INSERT OR UPDATE ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.assign_row_owner();

CREATE TRIGGER payments_assign_owner
  BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.assign_row_owner();

-- Cross-user customer/sale checks use auth.uid() when a user JWT is present.
CREATE OR REPLACE FUNCTION public.enforce_same_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_owner uuid := coalesce(auth.uid(), NEW.user_id);
BEGIN
  IF TG_TABLE_NAME = 'sales' AND NEW.customer_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.customers AS c
      WHERE c.id = NEW.customer_id
        AND c.user_id = v_owner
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
        AND c.user_id = v_owner
    ) THEN
      RAISE EXCEPTION 'payments.customer_id must belong to the same user'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.sale_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = NEW.sale_id
        AND s.user_id = v_owner
        AND s.customer_id = NEW.customer_id
    ) THEN
      RAISE EXCEPTION 'payments.sale_id must belong to the same user and customer'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Payments always belong to a sale. Deleting a sale removes its payments in
-- the same statement so customer balances cannot keep orphan payment rows.
-- ---------------------------------------------------------------------------

DELETE FROM public.payments
WHERE sale_id IS NULL;

ALTER TABLE public.payments
  DROP CONSTRAINT payments_sale_id_fkey;

ALTER TABLE public.payments
  ALTER COLUMN sale_id SET NOT NULL;

ALTER TABLE public.payments
  ADD CONSTRAINT payments_sale_id_fkey
  FOREIGN KEY (sale_id) REFERENCES public.sales (id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- Later payments cannot exceed the amount recorded as paid on the sale.
-- record_customer_payment updates amount_paid first, then inserts payments,
-- so this matches FIFO allocation without changing outstanding below 0.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_payment_within_recorded_paid()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_amount_paid numeric(12, 2);
  v_payments numeric(12, 2);
BEGIN
  SELECT s.amount_paid
  INTO v_amount_paid
  FROM public.sales AS s
  WHERE s.id = NEW.sale_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'payments.sale_id must reference a sale'
      USING ERRCODE = '23503';
  END IF;

  SELECT coalesce(sum(p.amount), 0)
  INTO v_payments
  FROM public.payments AS p
  WHERE p.sale_id = NEW.sale_id
    AND p.id IS DISTINCT FROM NEW.id;

  IF round(v_payments + NEW.amount, 2) > round(v_amount_paid, 2) THEN
    RAISE EXCEPTION 'Payment cannot exceed outstanding balance'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER payments_enforce_within_recorded_paid
  BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_payment_within_recorded_paid();

-- Editing a sale cannot lower amount_paid below later payments already applied.
CREATE OR REPLACE FUNCTION public.enforce_sale_covers_payments()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_payments numeric(12, 2);
BEGIN
  SELECT coalesce(sum(p.amount), 0)
  INTO v_payments
  FROM public.payments AS p
  WHERE p.sale_id = NEW.id;

  IF round(NEW.amount_paid, 2) < round(v_payments, 2) THEN
    RAISE EXCEPTION 'Sale amount paid cannot be less than recorded payments'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER sales_enforce_covers_payments
  BEFORE UPDATE ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_sale_covers_payments();

-- Keep payment customer_id aligned with the sale. Converting a credit sale to
-- a fully paid cash sale drops that sale's later payments in the same update.
CREATE OR REPLACE FUNCTION public.sync_payments_for_sale()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.customer_id IS NULL AND OLD.customer_id IS NOT NULL THEN
    DELETE FROM public.payments
    WHERE sale_id = NEW.id;
  ELSIF NEW.customer_id IS NOT NULL
    AND OLD.customer_id IS DISTINCT FROM NEW.customer_id THEN
    UPDATE public.payments
    SET customer_id = NEW.customer_id
    WHERE sale_id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER sales_sync_payments
  AFTER UPDATE OF customer_id ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_payments_for_sale();

-- ---------------------------------------------------------------------------
-- Tighten payment policies: a payment must target the caller's sale/customer.
-- ---------------------------------------------------------------------------

DROP POLICY payments_insert_own ON public.payments;
DROP POLICY payments_update_own ON public.payments;

CREATE POLICY payments_insert_own
  ON public.payments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND sale_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.customers AS c
      WHERE c.id = customer_id
        AND c.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = sale_id
        AND s.user_id = (SELECT auth.uid())
        AND s.customer_id = customer_id
    )
  );

CREATE POLICY payments_update_own
  ON public.payments
  FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND sale_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.customers AS c
      WHERE c.id = customer_id
        AND c.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = sale_id
        AND s.user_id = (SELECT auth.uid())
        AND s.customer_id = customer_id
    )
  );

REVOKE ALL ON FUNCTION public.assign_row_owner() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_payment_within_recorded_paid() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_sale_covers_payments() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sync_payments_for_sale() FROM PUBLIC, anon;

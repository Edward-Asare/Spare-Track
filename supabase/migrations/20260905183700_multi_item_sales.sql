-- Multi-item sales: one sale/transaction can contain many sale_items.
-- Existing single-item rows are backfilled as one sale_item each.
-- Recording and updating a sale (header + items + customer) is atomic via RPC.

-- ---------------------------------------------------------------------------
-- TABLE: sale_items
-- ---------------------------------------------------------------------------

CREATE TABLE public.sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES public.sales (id) ON DELETE CASCADE,
  item_name text NOT NULL,
  quantity integer NOT NULL,
  unit_price numeric(12, 2) NOT NULL,
  line_total numeric(12, 2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sale_items_item_name_required CHECK (btrim(item_name) <> ''),
  CONSTRAINT sale_items_quantity_positive CHECK (quantity > 0),
  CONSTRAINT sale_items_unit_price_non_negative CHECK (unit_price >= 0),
  CONSTRAINT sale_items_line_total_non_negative CHECK (line_total >= 0),
  CONSTRAINT sale_items_line_total_matches_qty_price CHECK (
    line_total = round(quantity * unit_price, 2)
  )
);

COMMENT ON TABLE public.sale_items IS
  'Line items that belong to a sale. Outstanding debt lives on the sale, not on each item.';

CREATE OR REPLACE FUNCTION public.normalize_sale_item()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.item_name := btrim(NEW.item_name);
  NEW.line_total := round(NEW.quantity * NEW.unit_price, 2);
  RETURN NEW;
END;
$$;

CREATE TRIGGER sale_items_normalize
  BEFORE INSERT OR UPDATE ON public.sale_items
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_sale_item();

CREATE INDEX sale_items_sale_id_idx ON public.sale_items (sale_id);
CREATE INDEX sale_items_item_name_idx ON public.sale_items (lower(item_name));

-- ---------------------------------------------------------------------------
-- Backfill: each existing sale becomes one line item
-- ---------------------------------------------------------------------------

INSERT INTO public.sale_items (
  sale_id,
  item_name,
  quantity,
  unit_price,
  line_total,
  created_at
)
SELECT
  s.id,
  s.item_name,
  s.quantity,
  s.unit_price,
  s.total_price,
  s.created_at
FROM public.sales AS s;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.sales)
     IS DISTINCT FROM (SELECT count(*) FROM public.sale_items)
  THEN
    RAISE EXCEPTION 'sale_items backfill did not match sales row count';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- sales: drop per-item columns, keep one total on the transaction
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.normalize_sale_financials()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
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

ALTER TABLE public.sales
  DROP CONSTRAINT sales_item_name_required,
  DROP CONSTRAINT sales_quantity_positive,
  DROP CONSTRAINT sales_unit_price_non_negative,
  DROP CONSTRAINT sales_total_matches_qty_price;

ALTER TABLE public.sales
  DROP COLUMN item_name,
  DROP COLUMN quantity,
  DROP COLUMN unit_price;

ALTER TABLE public.sales
  RENAME COLUMN total_price TO total_amount;

ALTER TABLE public.sales
  RENAME CONSTRAINT sales_total_price_non_negative TO sales_total_amount_non_negative;

CREATE OR REPLACE FUNCTION public.normalize_sale_financials()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.outstanding_amount := NEW.total_amount - NEW.amount_paid;

  IF NEW.amount_paid = NEW.total_amount THEN
    NEW.payment_status := 'paid';
  ELSIF NEW.amount_paid = 0 THEN
    NEW.payment_status := 'unpaid';
  ELSE
    NEW.payment_status := 'partial';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON TABLE public.sales IS
  'Shop sales (one row per transaction). Fully paid cash sales have customer_id NULL. Partial and unpaid sales require a customer. Line items live in sale_items.';

COMMENT ON COLUMN public.sales.total_amount IS
  'Grand total for the transaction. Must equal the sum of sale_items.line_total.';

-- ---------------------------------------------------------------------------
-- sale_items must belong to a sale owned by the same user
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_same_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
BEGIN
  IF TG_TABLE_NAME = 'sale_items' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = NEW.sale_id
        AND s.user_id = coalesce(auth.uid(), s.user_id)
    ) THEN
      RAISE EXCEPTION 'sale_items.sale_id must belong to the same user'
        USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
  END IF;

  v_owner := coalesce(auth.uid(), NEW.user_id);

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

CREATE TRIGGER sale_items_enforce_same_owner
  BEFORE INSERT OR UPDATE ON public.sale_items
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_same_owner();

-- ---------------------------------------------------------------------------
-- Label used by payment allocation / history (1 item name, or "N items")
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sale_items_summary(p_sale_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE
    WHEN count(*) = 0 THEN NULL
    WHEN count(*) = 1 THEN min(si.item_name)
    ELSE count(*)::text || ' items'
  END
  FROM public.sale_items AS si
  WHERE si.sale_id = p_sale_id;
$$;

-- ---------------------------------------------------------------------------
-- Deferred: sale total must equal item totals, and a sale must have items
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_sale_items_match_total()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_sale_id uuid;
  v_total numeric(12, 2);
  v_sum numeric(12, 2);
  v_count integer;
BEGIN
  IF TG_TABLE_NAME = 'sales' THEN
    v_sale_id := coalesce(NEW.id, OLD.id);
  ELSE
    v_sale_id := coalesce(NEW.sale_id, OLD.sale_id);
  END IF;

  SELECT s.total_amount
  INTO v_total
  FROM public.sales AS s
  WHERE s.id = v_sale_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(sum(si.line_total), 0), count(*)
  INTO v_sum, v_count
  FROM public.sale_items AS si
  WHERE si.sale_id = v_sale_id;

  IF v_count < 1 THEN
    RAISE EXCEPTION 'A sale must have at least one item'
      USING ERRCODE = '23514';
  END IF;

  IF round(v_sum, 2) IS DISTINCT FROM round(v_total, 2) THEN
    RAISE EXCEPTION 'Sale total must equal the sum of item line totals'
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER sales_items_match_total
  AFTER INSERT OR UPDATE OF total_amount ON public.sales
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_sale_items_match_total();

CREATE CONSTRAINT TRIGGER sale_items_match_sale_total
  AFTER INSERT OR UPDATE OR DELETE ON public.sale_items
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_sale_items_match_total();

-- ---------------------------------------------------------------------------
-- Validate the items payload used by record_sale / update_sale
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.normalize_sale_items_payload(p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_elem jsonb;
  v_name text;
  v_qty integer;
  v_price numeric(12, 2);
  v_line numeric(12, 2);
  v_out jsonb := '[]'::jsonb;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A sale must have at least one item'
      USING ERRCODE = '23514';
  END IF;

  IF jsonb_array_length(p_items) < 1 THEN
    RAISE EXCEPTION 'A sale must have at least one item'
      USING ERRCODE = '23514';
  END IF;

  FOR v_elem IN
    SELECT value
    FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_elem) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Each sale item must be an object'
        USING ERRCODE = '23514';
    END IF;

    v_name := btrim(v_elem->>'item_name');
    IF v_name IS NULL OR v_name = '' THEN
      RAISE EXCEPTION 'Enter the item or spare part.'
        USING ERRCODE = '23514';
    END IF;

    BEGIN
      v_qty := (v_elem->>'quantity')::integer;
    EXCEPTION
      WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RAISE EXCEPTION 'Quantity must be a whole number greater than 0.'
          USING ERRCODE = '23514';
    END;

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Quantity must be a whole number greater than 0.'
        USING ERRCODE = '23514';
    END IF;

    BEGIN
      v_price := round((v_elem->>'unit_price')::numeric, 2);
    EXCEPTION
      WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RAISE EXCEPTION 'Enter a valid unit price.'
          USING ERRCODE = '23514';
    END;

    IF v_price IS NULL THEN
      RAISE EXCEPTION 'Enter a valid unit price.'
        USING ERRCODE = '23514';
    END IF;

    IF v_price < 0 THEN
      RAISE EXCEPTION 'Unit price cannot be negative.'
        USING ERRCODE = '23514';
    END IF;

    v_line := round(v_qty * v_price, 2);

    v_out := v_out || jsonb_build_array(
      jsonb_build_object(
        'item_name', v_name,
        'quantity', v_qty,
        'unit_price', v_price,
        'line_total', v_line
      )
    );
  END LOOP;

  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.sale_items_grand_total(p_items jsonb)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT coalesce(round(sum((x->>'line_total')::numeric), 2), 0)
  FROM jsonb_array_elements(p_items) AS x;
$$;

CREATE OR REPLACE FUNCTION public.insert_sale_items(p_sale_id uuid, p_items jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_elem jsonb;
BEGIN
  FOR v_elem IN
    SELECT value
    FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.sale_items (
      sale_id,
      item_name,
      quantity,
      unit_price
    )
    VALUES (
      p_sale_id,
      v_elem->>'item_name',
      (v_elem->>'quantity')::integer,
      (v_elem->>'unit_price')::numeric
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_sale_customer(
  p_amount_paid numeric,
  p_total numeric,
  p_customer_name text,
  p_customer_phone text
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_name text := nullif(btrim(p_customer_name), '');
BEGIN
  IF p_amount_paid > p_total THEN
    RAISE EXCEPTION 'Amount paid cannot be more than the total.'
      USING ERRCODE = '23514';
  END IF;

  IF p_amount_paid < 0 THEN
    RAISE EXCEPTION 'Amount paid cannot be negative.'
      USING ERRCODE = '23514';
  END IF;

  IF p_total < 0 THEN
    RAISE EXCEPTION 'Total cannot be negative.'
      USING ERRCODE = '23514';
  END IF;

  IF p_amount_paid = p_total THEN
    IF v_name IS NULL THEN
      RETURN NULL;
    END IF;

    RETURN public.find_or_create_customer(v_name, p_customer_phone);
  END IF;

  IF p_total = 0 THEN
    RAISE EXCEPTION 'Partial payment cannot be used when the total is GH₵ 0.00.'
      USING ERRCODE = '23514';
  END IF;

  RETURN public.find_or_create_customer(v_name, p_customer_phone);
END;
$$;

-- ---------------------------------------------------------------------------
-- Atomic record / update
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_sale(
  p_items jsonb,
  p_amount_paid numeric,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_sale_date date DEFAULT CURRENT_DATE
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_items jsonb;
  v_total numeric(12, 2);
  v_paid numeric(12, 2);
  v_customer_id uuid;
  v_sale_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  IF p_sale_date IS NULL THEN
    RAISE EXCEPTION 'Sale date is required'
      USING ERRCODE = '23514';
  END IF;

  v_items := public.normalize_sale_items_payload(p_items);
  v_total := public.sale_items_grand_total(v_items);
  v_paid := round(p_amount_paid, 2);

  IF v_paid IS NULL THEN
    RAISE EXCEPTION 'Enter a valid amount paid.'
      USING ERRCODE = '23514';
  END IF;

  v_customer_id := public.resolve_sale_customer(
    v_paid,
    v_total,
    p_customer_name,
    p_customer_phone
  );

  INSERT INTO public.sales (
    customer_id,
    total_amount,
    amount_paid,
    payment_status,
    sale_date
  )
  VALUES (
    v_customer_id,
    v_total,
    v_paid,
    'paid',
    p_sale_date
  )
  RETURNING id INTO v_sale_id;

  PERFORM public.insert_sale_items(v_sale_id, v_items);

  RETURN v_sale_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_sale(
  p_sale_id uuid,
  p_items jsonb,
  p_amount_paid numeric,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_items jsonb;
  v_total numeric(12, 2);
  v_paid numeric(12, 2);
  v_customer_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.sales AS s
  WHERE s.id = p_sale_id
    AND s.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found'
      USING ERRCODE = 'P0002';
  END IF;

  v_items := public.normalize_sale_items_payload(p_items);
  v_total := public.sale_items_grand_total(v_items);
  v_paid := round(p_amount_paid, 2);

  IF v_paid IS NULL THEN
    RAISE EXCEPTION 'Enter a valid amount paid.'
      USING ERRCODE = '23514';
  END IF;

  v_customer_id := public.resolve_sale_customer(
    v_paid,
    v_total,
    p_customer_name,
    p_customer_phone
  );

  UPDATE public.sales
  SET
    customer_id = v_customer_id,
    total_amount = v_total,
    amount_paid = v_paid
  WHERE id = p_sale_id
    AND user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found'
      USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.sale_items
  WHERE sale_id = p_sale_id;

  PERFORM public.insert_sale_items(p_sale_id, v_items);

  RETURN p_sale_id;
END;
$$;

COMMENT ON FUNCTION public.record_sale(jsonb, numeric, text, text, date) IS
  'Records a sale, its line items, and (for credit) the customer in one transaction.';

COMMENT ON FUNCTION public.update_sale(uuid, jsonb, numeric, text, text) IS
  'Updates a sale header and replaces its line items in one transaction.';

-- ---------------------------------------------------------------------------
-- Later payments: allocate to the sale (transaction), not to each item
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_customer_payment(
  p_customer_id uuid,
  p_amount numeric,
  p_payment_date date DEFAULT CURRENT_DATE
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_amount numeric(12, 2);
  v_remaining numeric(12, 2);
  v_outstanding numeric(12, 2);
  v_apply numeric(12, 2);
  v_sale record;
  v_payment_id uuid;
  v_allocations jsonb := '[]'::jsonb;
  v_remaining_outstanding numeric(12, 2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('sparetrack.recording_payment', 'on', true);

  IF p_payment_date IS NULL THEN
    RAISE EXCEPTION 'Payment date is required'
      USING ERRCODE = '23514';
  END IF;

  v_amount := round(p_amount, 2);

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than 0'
      USING ERRCODE = '23514';
  END IF;

  PERFORM 1
  FROM public.customers AS c
  WHERE c.id = p_customer_id
    AND c.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found'
      USING ERRCODE = 'P0002';
  END IF;

  PERFORM 1
  FROM public.sales AS s
  WHERE s.customer_id = p_customer_id
    AND s.user_id = v_user_id
    AND s.outstanding_amount > 0
  ORDER BY s.id
  FOR UPDATE;

  SELECT coalesce(sum(s.outstanding_amount), 0)
  INTO v_outstanding
  FROM public.sales AS s
  WHERE s.customer_id = p_customer_id
    AND s.user_id = v_user_id
    AND s.outstanding_amount > 0;

  v_outstanding := round(v_outstanding, 2);

  IF v_outstanding <= 0 THEN
    RAISE EXCEPTION 'Customer has no outstanding balance'
      USING ERRCODE = '23514';
  END IF;

  IF v_amount > v_outstanding THEN
    RAISE EXCEPTION 'Payment cannot exceed outstanding balance'
      USING ERRCODE = '23514';
  END IF;

  v_remaining := v_amount;

  FOR v_sale IN
    SELECT s.id, s.outstanding_amount, public.sale_items_summary(s.id) AS item_name
    FROM public.sales AS s
    WHERE s.customer_id = p_customer_id
      AND s.user_id = v_user_id
      AND s.outstanding_amount > 0
    ORDER BY s.sale_date ASC, s.created_at ASC, s.id ASC
  LOOP
    EXIT WHEN v_remaining <= 0;

    v_apply := round(least(v_remaining, v_sale.outstanding_amount), 2);
    IF v_apply <= 0 THEN
      CONTINUE;
    END IF;

    UPDATE public.sales
    SET amount_paid = amount_paid + v_apply
    WHERE id = v_sale.id
      AND user_id = v_user_id
      AND outstanding_amount >= v_apply;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Could not apply payment to sale'
        USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.payments (
      user_id,
      customer_id,
      sale_id,
      amount,
      payment_date
    )
    VALUES (
      v_user_id,
      p_customer_id,
      v_sale.id,
      v_apply,
      p_payment_date
    )
    RETURNING id INTO v_payment_id;

    v_allocations := v_allocations || jsonb_build_object(
      'payment_id', v_payment_id,
      'sale_id', v_sale.id,
      'item_name', v_sale.item_name,
      'amount', v_apply
    );

    v_remaining := round(v_remaining - v_apply, 2);
  END LOOP;

  IF v_remaining > 0 THEN
    RAISE EXCEPTION 'Payment could not be fully applied'
      USING ERRCODE = 'P0001';
  END IF;

  v_remaining_outstanding := round(v_outstanding - v_amount, 2);

  RETURN jsonb_build_object(
    'remaining_outstanding', v_remaining_outstanding,
    'allocations', v_allocations
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

REVOKE ALL ON TABLE public.sale_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sale_items TO authenticated;
GRANT ALL ON TABLE public.sale_items TO service_role;

REVOKE ALL ON FUNCTION public.normalize_sale_item() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sale_items_summary(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_sale_items_match_total() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.normalize_sale_items_payload(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sale_items_grand_total(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.insert_sale_items(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_sale_customer(numeric, numeric, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_sale(jsonb, numeric, text, text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_sale(uuid, jsonb, numeric, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.normalize_sale_item() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sale_items_summary(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_sale_items_match_total() TO authenticated;
GRANT EXECUTE ON FUNCTION public.normalize_sale_items_payload(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sale_items_grand_total(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.insert_sale_items(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_sale_customer(numeric, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_sale(jsonb, numeric, text, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_sale(uuid, jsonb, numeric, text, text) TO authenticated;

-- Clients should record/update sales through the RPCs, not by composing
-- header + items across separate requests. Keep table INSERT for the RPCs
-- (SECURITY INVOKER) and for service_role.

-- ---------------------------------------------------------------------------
-- RLS: users only see sale_items for their own sales
-- ---------------------------------------------------------------------------

ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items FORCE ROW LEVEL SECURITY;

CREATE POLICY sale_items_select_own
  ON public.sale_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = sale_id
        AND s.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY sale_items_insert_own
  ON public.sale_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = sale_id
        AND s.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY sale_items_update_own
  ON public.sale_items
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = sale_id
        AND s.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = sale_id
        AND s.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY sale_items_delete_own
  ON public.sale_items
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.sales AS s
      WHERE s.id = sale_id
        AND s.user_id = (SELECT auth.uid())
    )
  );

NOTIFY pgrst, 'reload schema';

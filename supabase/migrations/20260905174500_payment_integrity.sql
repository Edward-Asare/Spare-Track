-- Payment integrity: later payments can only be inserted by
-- record_customer_payment, and a credit sale with payment history cannot
-- be converted into a cash sale (which would drop those rows).

-- ---------------------------------------------------------------------------
-- Block converting a credit sale into a cash sale when payments exist.
-- If there are no later payments, customer_id may still be cleared.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sync_payments_for_sale()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.customer_id IS NULL AND OLD.customer_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.payments AS p
      WHERE p.sale_id = NEW.id
    ) THEN
      RAISE EXCEPTION 'Cannot convert a credit sale with recorded payments into a cash sale'
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.customer_id IS NOT NULL
    AND OLD.customer_id IS DISTINCT FROM NEW.customer_id THEN
    UPDATE public.payments
    SET customer_id = NEW.customer_id
    WHERE sale_id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Mark the current transaction as a trusted payment recording.
-- current_setting(..., true) is local to this transaction (is_local = true).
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
    SELECT s.id, s.item_name, s.outstanding_amount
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

CREATE OR REPLACE FUNCTION public.require_payment_rpc()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_setting('sparetrack.recording_payment', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Payments must be recorded through record_customer_payment'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS payments_require_record_rpc ON public.payments;

CREATE TRIGGER payments_require_record_rpc
  BEFORE INSERT ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.require_payment_rpc();

DROP POLICY IF EXISTS payments_insert_own ON public.payments;

CREATE POLICY payments_insert_own
  ON public.payments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    current_setting('sparetrack.recording_payment', true) = 'on'
    AND user_id = (SELECT auth.uid())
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

CREATE INDEX IF NOT EXISTS payments_user_id_payment_date_idx
  ON public.payments (user_id, payment_date);

REVOKE ALL ON FUNCTION public.require_payment_rpc() FROM PUBLIC, anon;

NOTIFY pgrst, 'reload schema';

-- Atomic later payment toward a customer's outstanding credit.
-- One user payment may insert multiple payments rows (one per sale allocation)
-- so each row keeps a related sale/item for the audit trail.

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

  IF p_payment_date IS NULL THEN
    RAISE EXCEPTION 'Payment date is required'
      USING ERRCODE = '23514';
  END IF;

  v_amount := round(p_amount, 2);

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than 0'
      USING ERRCODE = '23514';
  END IF;

  -- Serialize payments for this customer, then lock outstanding sales.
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

COMMENT ON FUNCTION public.record_customer_payment(uuid, numeric, date) IS
  'Records a later credit payment and applies it to the oldest outstanding sales first. Inserts one payments row per sale allocation and updates sale amount_paid in a single transaction. Customer balance is the sum of sales.outstanding_amount.';

REVOKE ALL ON FUNCTION public.record_customer_payment(uuid, numeric, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_customer_payment(uuid, numeric, date) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 13 — LIFETIME CUSTOMER MILESTONES
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Three customers referred → 500 HP. Five → a free side. Ten → ₦1,000 meal
--  discount. Fifteen → two free sides and ₦1,500. Paid once each, ever.
--
--  These are not monthly. They are a running total, and the difference is not
--  cosmetic: a monthly milestone resets in January, a lifetime one does not.
--  The existing milestone machinery could only express the monthly kind -
--  claims are keyed by (milestone, ambassador, month) and the metric list has
--  no way to say "customers" - so this part extends it rather than bolting on
--  a second milestone system. There is one milestone table, and it now
--  understands both kinds.
--
--  "CUSTOMERS" MEANS COMPLETED FIRST ORDERS
--    A sign-up that never ordered is not a customer, and the brief says
--    "completed first-order customers". So the metric counts DISTINCT people
--    who ordered from this ambassador and whose order was delivered and paid -
--    the same order definition the score uses, so the two numbers agree.
--
--  WHY TWO ROWS AT THIRTEEN... FIFTEEN
--    The 15-customer step pays two different things. The table holds one
--    reward per row, so that step is two rows at the same threshold, one per
--    category. That is the existing design, and it works without change.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. Let a milestone say whether it is monthly or lifetime, and let it count
--    customers. Widening only: every existing row keeps its meaning, because
--    'monthly' is the default and it is what they already do.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ambassador_milestones DROP CONSTRAINT IF EXISTS ambassador_milestones_metric_check;
ALTER TABLE public.ambassador_milestones
  ADD CONSTRAINT ambassador_milestones_metric_check
  CHECK (metric IN ('orders', 'signups', 'shares', 'customers'));

ALTER TABLE public.ambassador_milestones
  ADD COLUMN IF NOT EXISTS basis text NOT NULL DEFAULT 'monthly';
ALTER TABLE public.ambassador_milestones DROP CONSTRAINT IF EXISTS ambassador_milestones_basis_check;
ALTER TABLE public.ambassador_milestones
  ADD CONSTRAINT ambassador_milestones_basis_check CHECK (basis IN ('monthly', 'lifetime'));

-- Names, so the screen does not have to invent them.
ALTER TABLE public.ambassador_milestones
  ADD COLUMN IF NOT EXISTS label text;

COMMENT ON COLUMN public.ambassador_milestones.basis IS
  'monthly = resets each programme month; lifetime = a running total, awarded once per ambassador forever.';
COMMENT ON COLUMN public.ambassador_milestones.metric IS
  'customers = distinct people whose first order was delivered and paid, attributed to this ambassador.';

-- ---------------------------------------------------------------------------
-- 2. A lifetime claim has no month.
--
--    period_month becomes nullable. The existing unique index keys on it, so a
--    NULL would not collide with itself - and would let the same lifetime
--    milestone be claimed twice. Two partial indexes replace the one, each
--    stating exactly one rule:
--      monthly  - one claim per milestone per ambassador per month
--      lifetime - one claim per milestone per ambassador, full stop
-- ---------------------------------------------------------------------------
ALTER TABLE public.ambassador_milestone_claims ALTER COLUMN period_month DROP NOT NULL;
ALTER TABLE public.ambassador_milestone_claims DROP CONSTRAINT IF EXISTS ambassador_milestone_claims_milestone_id_ambassador_id_peri_key;

DROP INDEX IF EXISTS public.uq_amb_claim_monthly;
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_claim_monthly
  ON public.ambassador_milestone_claims (milestone_id, ambassador_id, period_month)
  WHERE period_month IS NOT NULL;

DROP INDEX IF EXISTS public.uq_amb_claim_lifetime;
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_claim_lifetime
  ON public.ambassador_milestone_claims (milestone_id, ambassador_id)
  WHERE period_month IS NULL;

-- ---------------------------------------------------------------------------
-- 3. How many customers an ambassador has brought, lifetime.
--    One row per distinct customer, not per order: somebody who ordered four
--    times is one customer, which is what "3 customers" has to mean.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_customers(
    p_ambassador uuid, p_month text DEFAULT NULL
) RETURNS integer
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT count(DISTINCT a.customer_user_id)::integer
    FROM public.ambassador_order_attributions a
    JOIN public.orders o ON o.id = a.order_id
   WHERE a.ambassador_id = p_ambassador
     AND a.eligibility = 'eligible'
     AND o.status::text = 'delivered'
     AND o.payment_status::text IN ('paid', 'partially_refunded')
     AND a.customer_user_id IS NOT NULL
     AND a.customer_user_id <> p_ambassador
     AND (p_month IS NULL OR a.attributed_at >= (p_month || '-01')::timestamptz
                        AND a.attributed_at <  ((p_month || '-01')::date + interval '1 month')::timestamptz);
$function$;

COMMENT ON FUNCTION public.hg_ambassador_customers(uuid, text) IS
  'Distinct customers whose order was delivered and paid. Lifetime when p_month is null.';

-- ---------------------------------------------------------------------------
-- 4. The ladder, seeded. Label included so the screen and the report say the
--    same words as the brief.
-- ---------------------------------------------------------------------------
INSERT INTO public.ambassador_milestones (campus_id, metric, basis, threshold, reward_type, reward_amount, reward_uses, validity_days, auto_issue, is_active, label)
SELECT NULL, 'customers', 'lifetime', t.threshold, t.reward_type, t.reward_amount, t.uses, 60, false, true, t.label
  FROM (VALUES
    (3,  'hp',            500,    1, '3 customers — 500 HP'),
    (5,  'free_side',     1,      1, '5 customers — 1 free side'),
    (10, 'meal_discount', 1000,   1, '10 customers — ₦1,000 meal discount'),
    (15, 'free_side',     2,      1, '15 customers — 2 free sides'),
    (15, 'meal_discount', 1500,   1, '15 customers — ₦1,500 meal discount')
  ) AS t(threshold, reward_type, reward_amount, uses, label)
 WHERE NOT EXISTS (
   SELECT 1 FROM public.ambassador_milestones m
    WHERE m.campus_id IS NULL AND m.metric = 'customers' AND m.basis = 'lifetime'
      AND m.threshold = t.threshold AND m.reward_type = t.reward_type);

-- ---------------------------------------------------------------------------
-- 5. Evaluate lifetime milestones for one ambassador.
--
--    Returns every applicable step with progress, and creates a pending claim
--    for each step newly reached. It does NOT issue: a claim waits for a person
--    exactly as a monthly claim does. Re-running is safe - the partial unique
--    index is the backstop, and an existing claim is returned rather than
--    created again.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_evaluate_lifetime_milestones(p_ambassador uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_customers integer;
  v_campus    uuid;
  v_row       record;
  v_claim_id  uuid;
  v_out       jsonb := '[]'::jsonb;
BEGIN
  SELECT campus_id INTO v_campus FROM public.ambassadors WHERE profile_id = p_ambassador;
  v_customers := public.hg_ambassador_customers(p_ambassador, NULL);

  FOR v_row IN
    SELECT m.id, m.threshold, m.reward_type, m.reward_amount, m.reward_uses, m.label
      FROM public.ambassador_milestones m
     WHERE m.is_active AND m.basis = 'lifetime' AND m.metric = 'customers'
       AND (m.campus_id = v_campus OR m.campus_id IS NULL)
     ORDER BY m.threshold, m.reward_type
  LOOP
    v_claim_id := NULL;
    IF v_customers >= v_row.threshold THEN
      SELECT c.id INTO v_claim_id
        FROM public.ambassador_milestone_claims c
       WHERE c.milestone_id = v_row.id AND c.ambassador_id = p_ambassador
         AND c.period_month IS NULL;

      IF v_claim_id IS NULL THEN
        INSERT INTO public.ambassador_milestone_claims
          (milestone_id, ambassador_id, period_month, metric_value_at_claim, status)
        VALUES (v_row.id, p_ambassador, NULL, v_customers, 'pending_approval')
        ON CONFLICT DO NOTHING
        RETURNING id INTO v_claim_id;
        -- A concurrent run may have won the insert; read it back.
        IF v_claim_id IS NULL THEN
          SELECT c.id INTO v_claim_id FROM public.ambassador_milestone_claims c
           WHERE c.milestone_id = v_row.id AND c.ambassador_id = p_ambassador
             AND c.period_month IS NULL;
        END IF;
      END IF;
    END IF;

    v_out := v_out || jsonb_build_object(
      'milestone_id', v_row.id, 'label', v_row.label, 'threshold', v_row.threshold,
      'reward_type', v_row.reward_type, 'reward_amount', v_row.reward_amount,
      'reward_uses', v_row.reward_uses,
      'reached', v_customers >= v_row.threshold,
      'claim_id', v_claim_id,
      'claim_status', (SELECT status FROM public.ambassador_milestone_claims WHERE id = v_claim_id),
      'customers', v_customers);
  END LOOP;

  RETURN jsonb_build_object('ambassador_id', p_ambassador, 'customers', v_customers, 'milestones', v_out);
END
$function$;

COMMENT ON FUNCTION public.hg_evaluate_lifetime_milestones(uuid) IS
  'Progress against lifetime customer milestones, creating a pending claim for each step newly reached. Never issues - a person does that.';

-- ---------------------------------------------------------------------------
-- 6. Issue a reached lifetime claim.
--
--    Delegates to the one existing issuance path rather than paying directly,
--    so the ledger, the notification and the idempotency key all behave exactly
--    as they do for a monthly reward.
--
--    The claim's milestone claim id is passed through, which is what marks the
--    claim issued and prevents a second payment from the same claim.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_issue_lifetime_milestone(
    p_actor uuid, p_claim uuid, p_intent text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_claim public.ambassador_milestone_claims%ROWTYPE;
  v_ms    public.ambassador_milestones%ROWTYPE;
  v_month text;
  v_result jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT * INTO v_claim FROM public.ambassador_milestone_claims WHERE id = p_claim;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim_not_found'; END IF;
  IF v_claim.period_month IS NOT NULL THEN RAISE EXCEPTION 'not_a_lifetime_claim'; END IF;
  IF v_claim.status IN ('issued', 'rejected') THEN RAISE EXCEPTION 'claim_already_decided'; END IF;

  SELECT * INTO v_ms FROM public.ambassador_milestones WHERE id = v_claim.milestone_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'milestone_not_found'; END IF;

  -- A lifetime award still needs a month to hang on, because the grant ledger
  -- keys on one. It is the month the milestone was reached, not the month of
  -- the achievement, so it is written as today's programme month.
  v_month := to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY-MM');

  v_result := public.hg_issue_ambassador_grant_atomic(
     p_actor, v_claim.ambassador_id, v_ms.reward_type, v_ms.reward_amount, v_month,
     coalesce(v_ms.label, 'Lifetime milestone: ' || v_ms.threshold || ' ' || v_ms.metric),
     coalesce(v_ms.validity_days, 60), coalesce(v_ms.reward_uses, 1),
     'lifetime_milestone', v_claim.id, false,
     coalesce(p_intent, gen_random_uuid()::text));

  RETURN v_result;
END
$function$;

-- ---------------------------------------------------------------------------
-- 7. Let a lifetime claim through the issuance function.
--
--    The live function refuses a claim whose period_month differs from the
--    grant's month. That is exactly right for a monthly claim - it stops a
--    reward being issued against the wrong month's claim - and exactly wrong
--    for a lifetime one, which has no month at all and therefore can never
--    match.
--
--    Widened, not loosened: a monthly claim must still match its month. Only a
--    NULL month, which can only be a lifetime claim, is exempt. Patched in
--    place for the same reason as part 11 - the file in migrations/ is not the
--    live definition - and it raises rather than half-applying.
-- ---------------------------------------------------------------------------
DO $migration$
DECLARE
  definition text;
  needle     text;
BEGIN
  definition := pg_get_functiondef(
    'public.hg_issue_ambassador_grant_atomic(uuid,uuid,text,numeric,text,text,integer,integer,text,uuid,boolean,text)'::regprocedure);

  IF position('claim_row.period_month IS NOT NULL AND claim_row.period_month IS DISTINCT FROM p_month' IN definition) > 0 THEN
    RAISE NOTICE 'lifetime claims already accepted by the issuance function';
  ELSE
    needle := 'OR claim_row.period_month IS DISTINCT FROM p_month THEN';
    IF position(needle IN definition) = 0 THEN
      RAISE EXCEPTION 'claim month check anchor not found - refusing to guess';
    END IF;
    EXECUTE replace(definition, needle,
      'OR (claim_row.period_month IS NOT NULL AND claim_row.period_month IS DISTINCT FROM p_month) THEN');
    RAISE NOTICE 'issuance function now accepts a lifetime claim with no month';
  END IF;
END $migration$;

-- ---------------------------------------------------------------------------
-- 8. Permissions.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.hg_ambassador_customers(uuid, text),
                       public.hg_evaluate_lifetime_milestones(uuid),
                       public.hg_issue_lifetime_milestone(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_customers(uuid, text),
                          public.hg_evaluate_lifetime_milestones(uuid),
                          public.hg_issue_lifetime_milestone(uuid, uuid, text)
  TO service_role;

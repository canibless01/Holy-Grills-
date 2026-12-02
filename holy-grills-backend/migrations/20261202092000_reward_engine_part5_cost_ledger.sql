-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 7 — ONE LEDGER FOR WHAT REWARDS COST
-- ═══════════════════════════════════════════════════════════════════════════
--
--  The reward ledger and the free-side ledger are the same question asked
--  twice ("what did we hand out, and what did it cost"), so they are one table
--  with a category, not two tables that disagree.
--
--  THE RULE THAT SHAPES EVERYTHING HERE: a granted meal discount is not
--  spending. A ₦2,000 voucher that nobody uses costs ₦0. So every row carries
--  a basis:
--
--     commitment  what we promised — the ceiling. Never reported as spend.
--     actual      what left the building — a side cooked, an HP point issued,
--                 a voucher redeemed.
--
--  Anything that reports "we spent ₦X this month" reads basis = 'actual'.
--  Reading commitments as spend is how a reward programme looks unaffordable
--  in a month where nobody collected anything.
--
--  COSTS: free sides are costed at ingredient cost only (no margin, no price),
--  HP at the internal rate in system_settings.hp_internal_cost_naira, default
--  ₦0.185 per point.
--
--  NOTHING HERE CAN BREAK A CHECKOUT. Every trigger body is wrapped: the ledger
--  is an observation, the order is the truth. If a ledger write fails, it warns
--  and gets out of the way.
--
--  Re-runnable: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE, triggers dropped.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. The internal rate, so ₦0.185 is a setting and not a magic number in four
--    different reports.
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
SELECT 'hp_internal_cost_naira', '0.185'::jsonb, NULL, false, now()
 WHERE NOT EXISTS (SELECT 1 FROM public.system_settings
                    WHERE key = 'hp_internal_cost_naira' AND campus_id IS NULL);

CREATE OR REPLACE FUNCTION public.hg_hp_naira_rate()
RETURNS numeric
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(
    (SELECT (value #>> '{}')::numeric FROM public.system_settings
      WHERE key = 'hp_internal_cost_naira' AND campus_id IS NULL LIMIT 1),
    0.185);
$function$;

CREATE OR REPLACE FUNCTION public.hg_hp_naira(p_points integer)
RETURNS numeric
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT round(coalesce(p_points, 0) * public.hg_hp_naira_rate(), 2);
$function$;

-- ---------------------------------------------------------------------------
-- 2. Ingredient cost on the free-side catalogue.
--    A free side has a price of ₦0 on the order; its cost is what the kitchen
--    actually spends. Null means "not costed yet", which the report shows as
--    an explicit gap rather than as a reassuring zero.
-- ---------------------------------------------------------------------------
ALTER TABLE public.free_side_items
  ADD COLUMN IF NOT EXISTS ingredient_cost numeric(12,2);

COMMENT ON COLUMN public.free_side_items.ingredient_cost IS
  'Ingredients only — no margin, no menu price. NULL = not costed yet (reported as a gap, never as zero).';

-- ---------------------------------------------------------------------------
-- 3. Normalise where a credit came from. `free_side_credits.source` is a free
--    string that different call sites fill differently, which is why "who got
--    these credits" could not be answered. The original is kept untouched; this
--    classifies it.
-- ---------------------------------------------------------------------------
ALTER TABLE public.free_side_credits
  ADD COLUMN IF NOT EXISTS source_kind text,
  ADD COLUMN IF NOT EXISTS unit_cost numeric(12,2);

UPDATE public.free_side_credits
   SET source_kind = CASE
     WHEN lower(coalesce(source, '')) ~ 'ambassador|milestone|programme|program' THEN 'ambassador'
     WHEN lower(coalesce(source, '')) ~ 'team|staff|internal'                        THEN 'team_member'
     WHEN lower(coalesce(source, '')) ~ 'signup|welcome|referral|birthday|loyalty|customer' THEN 'customer'
     ELSE 'other'
   END
 WHERE source_kind IS NULL;

ALTER TABLE public.free_side_credits DROP CONSTRAINT IF EXISTS free_side_credits_source_kind_check;
ALTER TABLE public.free_side_credits
  ADD CONSTRAINT free_side_credits_source_kind_check
  CHECK (source_kind IS NULL OR source_kind IN ('customer', 'ambassador', 'team_member', 'other'));

-- ---------------------------------------------------------------------------
-- 4. The ledger itself.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hg_reward_expenditure (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id       uuid REFERENCES public.campuses(id),
  -- hp | free_side | meal_discount
  category        text NOT NULL CHECK (category IN ('hp', 'free_side', 'meal_discount')),
  -- customer | ambassador | team_member | other
  recipient_kind  text NOT NULL DEFAULT 'other'
                    CHECK (recipient_kind IN ('customer', 'ambassador', 'team_member', 'other')),
  recipient_id    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  -- commitment (a promise) | actual (money or stock that moved)
  basis           text NOT NULL CHECK (basis IN ('commitment', 'actual')),
  -- who or what caused it: automatic | manual | seed
  origin          text NOT NULL DEFAULT 'automatic' CHECK (origin IN ('automatic', 'manual', 'seed')),
  hp_points       integer NOT NULL DEFAULT 0,
  quantity        numeric(12,2) NOT NULL DEFAULT 0,
  unit_cost       numeric(12,2),
  amount_naira    numeric(12,2) NOT NULL DEFAULT 0,
  month           text,
  label           text,
  reference_table text,
  reference_id    uuid,
  actor_id        uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- One row per real event. Re-running a backfill or re-firing a trigger cannot
-- double-count the money.
CREATE UNIQUE INDEX IF NOT EXISTS ux_hg_reward_expenditure_event
  ON public.hg_reward_expenditure (category, basis, reference_table, reference_id, coalesce(label, ''));

CREATE INDEX IF NOT EXISTS idx_hg_reward_expenditure_month
  ON public.hg_reward_expenditure (month, category, basis);
CREATE INDEX IF NOT EXISTS idx_hg_reward_expenditure_campus
  ON public.hg_reward_expenditure (campus_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hg_reward_expenditure_recipient
  ON public.hg_reward_expenditure (recipient_id, created_at DESC);

ALTER TABLE public.hg_reward_expenditure ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hg_reward_expenditure_service ON public.hg_reward_expenditure;
CREATE POLICY hg_reward_expenditure_service ON public.hg_reward_expenditure
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.hg_reward_expenditure FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hg_reward_expenditure TO service_role;

-- ---------------------------------------------------------------------------
-- 5. The writer. Idempotent, so a retried trigger is a no-op.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_record_reward_expenditure(
  p_category text, p_basis text, p_recipient uuid, p_amount numeric DEFAULT 0,
  p_hp integer DEFAULT 0, p_quantity numeric DEFAULT 0, p_unit_cost numeric DEFAULT NULL,
  p_reference_table text DEFAULT NULL, p_reference_id uuid DEFAULT NULL,
  p_label text DEFAULT NULL, p_campus uuid DEFAULT NULL, p_origin text DEFAULT 'automatic',
  p_actor uuid DEFAULT NULL, p_metadata jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_id uuid; v_kind text := 'other'; v_month text; v_campus uuid; v_amount numeric;
BEGIN
  IF p_recipient IS NOT NULL THEN
    SELECT CASE
             WHEN EXISTS (SELECT 1 FROM public.ambassadors a
                           WHERE a.profile_id = p_recipient AND a.status = 'active') THEN 'ambassador'
             WHEN to_regclass('public.team_memberships') IS NOT NULL
                  AND EXISTS (SELECT 1 FROM public.team_memberships m
                               WHERE m.profile_id = p_recipient AND m.active)      THEN 'team_member'
             ELSE 'customer'
           END
      INTO v_kind;
    SELECT p.campus_id INTO v_campus FROM public.profiles p WHERE p.id = p_recipient;
  END IF;
  v_campus := coalesce(p_campus, v_campus);
  v_month := to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY-MM');
  v_amount := round(coalesce(p_amount, 0), 2);

  INSERT INTO public.hg_reward_expenditure(
      campus_id, category, recipient_kind, recipient_id, basis, origin,
      hp_points, quantity, unit_cost, amount_naira, month, label,
      reference_table, reference_id, actor_id, metadata)
  VALUES (v_campus, p_category, v_kind, p_recipient, p_basis, coalesce(p_origin, 'automatic'),
          coalesce(p_hp, 0), coalesce(p_quantity, 0), p_unit_cost, v_amount, v_month, p_label,
          p_reference_table, p_reference_id, p_actor, coalesce(p_metadata, '{}'::jsonb))
  ON CONFLICT (category, basis, reference_table, reference_id, coalesce(label, '')) DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END
$function$;

-- ---------------------------------------------------------------------------
-- 6. Automatic capture.
--    Each trigger is a thin wrapper: find the event, hand it to the writer, and
--    never let a ledger problem escape into the transaction that caused it.
-- ---------------------------------------------------------------------------

-- 6a. A credit granted: a commitment, priced at ingredient cost when we know it.
CREATE OR REPLACE FUNCTION public.hg_ledger_free_side_issued()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_unit numeric; v_cost numeric;
BEGIN
  BEGIN
    v_unit := NEW.unit_cost;
    v_cost := round(coalesce(v_unit, 0) * coalesce(NEW.credits_remaining, 0), 2);
    PERFORM public.hg_record_reward_expenditure(
      p_category        => 'free_side',
      p_basis           => 'commitment',
      p_recipient       => NEW.user_id,
      p_amount          => v_cost,
      p_quantity        => coalesce(NEW.credits_remaining, 0),
      p_unit_cost       => v_unit,
      p_reference_table => 'free_side_credits',
      p_reference_id    => NEW.id,
      p_label           => coalesce(NEW.source, 'free side credit'),
      p_campus          => NEW.campus_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward ledger: could not record the free side issue %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END
$function$;

-- 6b. A ₦0 line on a real order: an actual cost, matched to the free-side plan
--     the checkout wrote into the order's status log.
CREATE OR REPLACE FUNCTION public.hg_ledger_free_side_redeemed()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_item public.free_side_items%ROWTYPE;
  v_plan jsonb;
  v_campus uuid;
BEGIN
  IF coalesce(NEW.price_snapshot, 0) <> 0 THEN RETURN NEW; END IF;
  BEGIN
    SELECT o.campus_id INTO v_campus FROM public.orders o WHERE o.id = NEW.order_id;

    -- The checkout records exactly which free sides it consumed.
    SELECT l.metadata -> 'free_side_plan' INTO v_plan
      FROM public.order_status_logs l
     WHERE l.order_id = NEW.order_id AND l.metadata ? 'free_side_plan'
     ORDER BY l.created_at DESC LIMIT 1;

    IF v_plan IS NULL OR jsonb_array_length(v_plan) = 0 THEN RETURN NEW; END IF;
    -- Is this ₦0 line one of the planned free sides? Match on the item id first,
    -- then on the snapshot name, because the line stores the name.
    SELECT * INTO v_item
      FROM public.free_side_items i
     WHERE i.id IN (SELECT (e ->> 'free_side_item_id')::uuid FROM jsonb_array_elements(v_plan) e
                     WHERE e ->> 'free_side_item_id' IS NOT NULL)
       AND coalesce(i.name, '') = coalesce(NEW.name_snapshot, '')
     LIMIT 1;
    IF NOT FOUND THEN
      SELECT * INTO v_item FROM public.free_side_items i
       WHERE coalesce(i.name, '') = coalesce(NEW.name_snapshot, '')
         AND (v_campus IS NULL OR i.campus_id = v_campus OR i.campus_id IS NULL)
       LIMIT 1;
    END IF;
    IF NOT FOUND THEN RETURN NEW; END IF;

    -- Ingredient cost only. A side that has not been costed records as
    -- unit_cost NULL and amount 0, and the report counts it as a gap.
    PERFORM public.hg_record_reward_expenditure(
      p_category        => 'free_side',
      p_basis           => 'actual',
      p_recipient       => NULL,
      p_amount          => round(coalesce(v_item.ingredient_cost, 0) * coalesce(NEW.quantity, 1), 2),
      p_quantity        => coalesce(NEW.quantity, 1),
      p_unit_cost       => v_item.ingredient_cost,
      p_reference_table => 'order_items',
      p_reference_id    => NEW.id,
      p_label           => coalesce(v_item.name, NEW.name_snapshot),
      p_campus          => v_campus);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward ledger: could not record the free side redemption on order item %: %',
      NEW.id, SQLERRM;
  END;
  RETURN NEW;
END
$function$;

-- 6c. HP handed out by the reward engine: costed at the internal rate.
--     Scoped on purpose — ordinary order-earned HP is a loyalty balance, not a
--     reward programme cost, and mixing them would make both unreadable.
CREATE OR REPLACE FUNCTION public.hg_ledger_hp_awarded()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF NEW.type <> 'earn' THEN RETURN NEW; END IF;
  -- IS NULL is not redundant. `NULL NOT IN (...)` evaluates to NULL, not true,
  -- so a row with no reference_type fell straight through this guard and was
  -- recorded as reward spend. That is the ordinary case: HP earned from an
  -- order carries no reference_type. The effect was a cost report that counted
  -- every loyalty point ever awarded as programme spend.
  IF NEW.reference_type IS NULL
     OR NEW.reference_type NOT IN ('birthday', 'ambassador_grant') THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM public.hg_record_reward_expenditure(
      p_category        => 'hp',
      p_basis           => 'actual',
      p_recipient       => NEW.user_id,
      p_amount          => public.hg_hp_naira(NEW.amount),
      p_hp              => NEW.amount,
      p_quantity        => NEW.amount,
      p_unit_cost       => public.hg_hp_naira_rate(),
      p_reference_table => 'hp_transactions',
      p_reference_id    => NEW.id,
      p_label           => NEW.reference_type,
      p_campus          => NEW.campus_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward ledger: could not record birthday/grant HP %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END
$function$;

-- 6d. A meal discount granted is a commitment capped at max_meal_value; a use
--     spent is actual. Never the same number, never confused.
CREATE OR REPLACE FUNCTION public.hg_ledger_meal_discount()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_used integer;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      PERFORM public.hg_record_reward_expenditure(
        p_category        => 'meal_discount',
        p_basis           => 'commitment',
        p_recipient       => NEW.ambassador_id,
        p_amount          => round(coalesce(NEW.max_meal_value, 0) * coalesce(NEW.uses_total, 1), 2),
        p_quantity        => coalesce(NEW.uses_total, 1),
        p_unit_cost       => NEW.max_meal_value,
        p_reference_table => 'ambassador_meal_discounts',
        p_reference_id    => NEW.id,
        p_label           => coalesce(NEW.code, 'meal discount'),
        p_origin          => 'automatic',
        -- Read through to_jsonb: recipient_kind is added by part 1, and a
        -- database that has not run part 1 must still be able to record the
        -- discount rather than silently dropping it.
        p_metadata        => jsonb_build_object('code', NEW.code, 'recipient_kind',
                               coalesce(to_jsonb(NEW) ->> 'recipient_kind', 'ambassador')));
      RETURN NEW;
    END IF;

    v_used := coalesce(OLD.uses_remaining, 0) - coalesce(NEW.uses_remaining, 0);
    IF v_used <= 0 THEN RETURN NEW; END IF;
    PERFORM public.hg_record_reward_expenditure(
      p_category        => 'meal_discount',
      p_basis           => 'actual',
      p_recipient       => NEW.ambassador_id,
      p_amount          => round(coalesce(NEW.max_meal_value, 0) * v_used, 2),
      p_quantity        => v_used,
      p_unit_cost       => NEW.max_meal_value,
      p_reference_table => 'ambassador_meal_discounts',
      p_reference_id    => NEW.id,
      p_label           => 'redeemed:' || coalesce(OLD.uses_remaining, 0) || '->' || coalesce(NEW.uses_remaining, 0),
      p_origin          => 'automatic');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reward ledger: could not record the meal discount: %', SQLERRM;
  END;
  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS trg_hg_ledger_free_side_issued ON public.free_side_credits;
CREATE TRIGGER trg_hg_ledger_free_side_issued
  AFTER INSERT ON public.free_side_credits
  FOR EACH ROW EXECUTE FUNCTION public.hg_ledger_free_side_issued();

DROP TRIGGER IF EXISTS trg_hg_ledger_free_side_redeemed ON public.order_items;
CREATE TRIGGER trg_hg_ledger_free_side_redeemed
  AFTER INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.hg_ledger_free_side_redeemed();

DROP TRIGGER IF EXISTS trg_hg_ledger_hp_awarded ON public.hp_transactions;
CREATE TRIGGER trg_hg_ledger_hp_awarded
  AFTER INSERT ON public.hp_transactions
  FOR EACH ROW EXECUTE FUNCTION public.hg_ledger_hp_awarded();

DROP TRIGGER IF EXISTS trg_hg_ledger_meal_discount ON public.ambassador_meal_discounts;
CREATE TRIGGER trg_hg_ledger_meal_discount
  AFTER INSERT OR UPDATE OF uses_remaining ON public.ambassador_meal_discounts
  FOR EACH ROW EXECUTE FUNCTION public.hg_ledger_meal_discount();

-- ---------------------------------------------------------------------------
-- 7. The report. Issued / redeemed / cost / unredeemed, per month, campus and
--    source — the four numbers the brief asked for, and the one gap that
--    matters (rewards we handed out that nobody has collected).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_reward_cost_report(
    p_month text DEFAULT NULL,
    p_campus uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE m text := coalesce(p_month, to_char(now() AT TIME ZONE 'Africa/Lagos', 'YYYY-MM'));
        v jsonb;
BEGIN
  IF m !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  WITH scoped AS (
    SELECT * FROM public.hg_reward_expenditure
     WHERE month = m AND (p_campus IS NULL OR campus_id = p_campus OR campus_id IS NULL)
  ), by_cat AS (
    SELECT category,
           coalesce(sum(quantity)       FILTER (WHERE basis = 'commitment'), 0) AS committed_units,
           coalesce(sum(amount_naira)   FILTER (WHERE basis = 'commitment'), 0) AS committed_naira,
           coalesce(sum(quantity)       FILTER (WHERE basis = 'actual'), 0)     AS actual_units,
           coalesce(sum(amount_naira)   FILTER (WHERE basis = 'actual'), 0)     AS actual_naira,
           coalesce(sum(hp_points)      FILTER (WHERE basis = 'actual'), 0)     AS actual_hp,
           count(*) FILTER (WHERE unit_cost IS NULL)                            AS uncosted_rows
      FROM scoped GROUP BY category
  )
  SELECT jsonb_build_object(
    'month', m,
    'campus_id', p_campus,
    'hp_rate', public.hg_hp_naira_rate(),
    'categories', coalesce((SELECT jsonb_object_agg(category, jsonb_build_object(
                        'committed_units', committed_units, 'committed_naira', committed_naira,
                        'actual_units', actual_units, 'actual_naira', actual_naira,
                        'actual_hp', actual_hp, 'uncosted_rows', uncosted_rows))
                      FROM by_cat), '{}'::jsonb),
    -- What it truly cost. Commitments are deliberately absent.
    'actual_total_naira', coalesce((SELECT sum(amount_naira) FROM scoped WHERE basis = 'actual'), 0),
    -- What we have promised and not yet spent: the honest liability figure.
    'unredeemed_commitment_naira', coalesce((SELECT sum(amount_naira) FROM scoped WHERE basis = 'commitment'), 0),
    'unredeemed_units', coalesce((SELECT sum(quantity) FROM scoped WHERE basis = 'commitment'), 0),
    -- Units we owe but cannot price, because nothing in the catalogue carries an
    -- ingredient cost yet. Reported as a number of units on purpose: a naira
    -- figure here would be a guess dressed up as a liability.
    'unpriced_commitment_units', coalesce((SELECT sum(quantity) FROM scoped
                                            WHERE basis = 'commitment' AND unit_cost IS NULL), 0),
    'recipient_mix', coalesce((SELECT jsonb_object_agg(recipient_kind, n) FROM (
                        SELECT recipient_kind, count(*) n FROM scoped GROUP BY recipient_kind) t), '{}'::jsonb),
    -- Rewards handed out that the person has not used, by who is holding them.
    'outstanding_by_recipient', coalesce((SELECT jsonb_agg(jsonb_build_object(
                        'recipient_id', recipient_id, 'kind', recipient_kind,
                        'committed_naira', committed, 'units', units) ORDER BY committed DESC)
                      FROM (SELECT recipient_id, recipient_kind, sum(amount_naira) committed,
                                   sum(quantity) units
                              FROM scoped WHERE basis = 'commitment' GROUP BY 1, 2) o), '[]'::jsonb)
  ) INTO v;
  RETURN v;
END
$function$;

REVOKE ALL ON FUNCTION public.hg_hp_naira_rate(), public.hg_hp_naira(integer),
              public.hg_record_reward_expenditure(text, text, uuid, numeric, integer, numeric, numeric, text, uuid, text, uuid, text, uuid, jsonb),
              public.hg_reward_cost_report(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_hp_naira_rate(), public.hg_hp_naira(integer),
              public.hg_record_reward_expenditure(text, text, uuid, numeric, integer, numeric, numeric, text, uuid, text, uuid, text, uuid, jsonb),
              public.hg_reward_cost_report(text, uuid)
  TO service_role;

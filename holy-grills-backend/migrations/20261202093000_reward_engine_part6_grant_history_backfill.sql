-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 6 — WHAT HAS ALREADY BEEN GRANTED
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Parts 1-5 add capture for everything from the moment they run. They say
--  nothing about what was already handed out, so a report for a past month
--  would read zero — which looks like "we never gave anything away" rather
--  than "the ledger started on the 1st".
--
--  This part backfills from the three tables that already hold the truth:
--
--    ambassador_grants          the programme's own grant record, every award,
--                               its month, category and amount
--    ambassador_meal_discounts  vouchers already issued
--    free_side_credits          credits already granted
--
--  Two rules, or a backfill is worse than no backfill:
--
--    1. IDEMPOTENT. Every insert is ON CONFLICT DO NOTHING against the same
--       unique event key the live writers use, so running this after the live
--       capture has already recorded a row adds nothing.
--    2. MARKED. Every backfilled row is origin = 'seed', so a report can tell
--       a reconstructed figure from one the triggers watched happen.
--
--  It records history as COMMITMENT, not actual: for a past month we know what
--  was promised. What was redeemed is only knowable where a redemption was
--  recorded, and inventing it would be a guess wearing a number's clothes.
--
--  Re-runnable. Nothing is dropped, nothing is deleted.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. Every ambassador grant ever issued -> one commitment row.
-- ---------------------------------------------------------------------------
INSERT INTO public.hg_reward_expenditure(
    campus_id, category, recipient_kind, recipient_id, basis, origin,
    hp_points, quantity, unit_cost, amount_naira, month, label,
    reference_table, reference_id, actor_id, metadata, created_at)
SELECT a.campus_id,
       g.reward_category,
       'ambassador',
       g.ambassador_id,
       'commitment',
       'seed',
       CASE WHEN g.reward_category = 'hp' THEN g.amount::integer ELSE 0 END,
       CASE WHEN g.reward_category = 'hp' THEN 0 ELSE coalesce(g.uses_count, 1) END,
       CASE WHEN g.reward_category = 'hp' THEN public.hg_hp_naira_rate() ELSE g.amount END,
       CASE WHEN g.reward_category = 'hp'
            THEN public.hg_hp_naira(g.amount::integer)
            ELSE round(g.amount * coalesce(g.uses_count, 1), 2) END,
       g.month,
       'grant ' || g.reward_category || ' (' || g.source || ')',
       'ambassador_grants',
       g.id,
       g.issued_by,
       jsonb_build_object('backfilled', true, 'source', g.source,
                          'status', g.status, 'reason', g.reason),
       g.issued_at
  FROM public.ambassador_grants g
  JOIN public.ambassadors a ON a.profile_id = g.ambassador_id
 WHERE g.status = 'issued'
   -- Do not re-count a grant whose actual award was already recorded by a live
   -- trigger. A December voucher inserts its own commitment row; without this
   -- guard the backfill would add a second one for the same voucher, and the
   -- month would owe double what it owes. The linked id is the join between the
   -- programme's record and the concrete thing it produced.
   AND NOT EXISTS (
         SELECT 1 FROM public.hg_reward_expenditure e
          WHERE (g.hp_transaction_id IS NOT NULL AND e.reference_table = 'hp_transactions'
                 AND e.reference_id = g.hp_transaction_id)
             OR (g.meal_discount_id IS NOT NULL AND e.reference_table = 'ambassador_meal_discounts'
                 AND e.reference_id = g.meal_discount_id)
             OR (g.free_side_grant_id IS NOT NULL AND e.reference_table = 'free_side_credits'
                 AND e.reference_id = g.free_side_grant_id))
ON CONFLICT (category, basis, reference_table, reference_id, coalesce(label, '')) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Vouchers already issued -> commitment at face value.
-- ---------------------------------------------------------------------------
INSERT INTO public.hg_reward_expenditure(
    campus_id, category, recipient_kind, recipient_id, basis, origin,
    quantity, unit_cost, amount_naira, month, label,
    reference_table, reference_id, actor_id, metadata, created_at)
SELECT a.campus_id,
       'meal_discount',
       coalesce(to_jsonb(d) ->> 'recipient_kind', 'ambassador'),
       d.ambassador_id,
       'commitment',
       'seed',
       coalesce(d.uses_total, 1),
       d.max_meal_value,
       round(d.max_meal_value * coalesce(d.uses_total, 1), 2),
       to_char(d.created_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM'),
       coalesce(d.code, 'meal discount'),
       'ambassador_meal_discounts',
       d.id,
       d.created_by,
       jsonb_build_object('backfilled', true, 'uses_remaining', d.uses_remaining,
                          'expires_at', d.expires_at, 'status', d.status),
       d.created_at
  FROM public.ambassador_meal_discounts d
  LEFT JOIN public.ambassadors a ON a.profile_id = d.ambassador_id
ON CONFLICT (category, basis, reference_table, reference_id, coalesce(label, '')) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Free-side credits already granted -> commitment at ingredient cost when
--    it is known. The unit cost may be null on the credit row; the catalogue is
--    the better source, and null stays null rather than becoming a fake zero.
-- ---------------------------------------------------------------------------
INSERT INTO public.hg_reward_expenditure(
    campus_id, category, recipient_kind, recipient_id, basis, origin,
    quantity, unit_cost, amount_naira, month, label,
    reference_table, reference_id, metadata, created_at)
SELECT c.campus_id,
       'free_side',
       coalesce(c.source_kind,
                CASE WHEN EXISTS (SELECT 1 FROM public.team_memberships m
                                   WHERE m.profile_id = c.user_id AND m.active)
                     THEN 'team_member' ELSE 'customer' END),
       c.user_id,
       'commitment',
       'seed',
       coalesce(c.credits_remaining, 0),
       c.unit_cost,
       CASE WHEN c.unit_cost IS NULL THEN 0
            ELSE round(c.unit_cost * coalesce(c.credits_remaining, 0), 2) END,
       coalesce(c.month, to_char(c.created_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM')),
       coalesce(c.source, 'free side credit'),
       'free_side_credits',
       c.id,
       jsonb_build_object('backfilled', true, 'source', c.source,
                          'expires_at', c.expires_at, 'priced', c.unit_cost IS NOT NULL),
       c.created_at
  FROM public.free_side_credits c
ON CONFLICT (category, basis, reference_table, reference_id, coalesce(label, '')) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. How much of the ledger is reconstructed, so nobody mistakes a backfilled
--    month for an observed one.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_reward_ledger_coverage()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'by_origin', coalesce((SELECT jsonb_object_agg(origin, n) FROM (
        SELECT origin, count(*) n FROM public.hg_reward_expenditure GROUP BY origin) t), '{}'::jsonb),
    'earliest_observed', (SELECT min(created_at) FROM public.hg_reward_expenditure WHERE origin <> 'seed'),
    'earliest_any',      (SELECT min(created_at) FROM public.hg_reward_expenditure),
    -- Grants recorded in the programme's own table versus rows we hold for them.
    'grants_recorded',   (SELECT count(*) FROM public.ambassador_grants WHERE status = 'issued'),
    'grants_in_ledger',  (SELECT count(DISTINCT reference_id) FROM public.hg_reward_expenditure
                           WHERE reference_table = 'ambassador_grants'),
    -- A grant counts as covered if the ledger holds it directly OR under the
    -- award it produced (an HP transaction, a voucher, a credit). Counting only
    -- direct rows reported a grant whose award was captured by a trigger as
    -- "missing", which is the opposite of the truth.
    'grants_missing',    (SELECT count(*) FROM public.ambassador_grants g
                           WHERE g.status = 'issued'
                             AND NOT EXISTS (SELECT 1 FROM public.hg_reward_expenditure e
                                              WHERE (e.reference_table = 'ambassador_grants' AND e.reference_id = g.id)
                                                 OR (g.hp_transaction_id IS NOT NULL AND e.reference_table = 'hp_transactions'
                                                     AND e.reference_id = g.hp_transaction_id)
                                                 OR (g.meal_discount_id IS NOT NULL AND e.reference_table = 'ambassador_meal_discounts'
                                                     AND e.reference_id = g.meal_discount_id)
                                                 OR (g.free_side_grant_id IS NOT NULL AND e.reference_table = 'free_side_credits'
                                                     AND e.reference_id = g.free_side_grant_id))));
$function$;

REVOKE ALL ON FUNCTION public.hg_reward_ledger_coverage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_reward_ledger_coverage() TO service_role;

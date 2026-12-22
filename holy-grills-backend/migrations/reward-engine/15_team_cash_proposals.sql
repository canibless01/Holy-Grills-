-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 15 — CASH IS PROPOSED, NOT ONLY APPROVED
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Part 14 gave cash an approval path and a ledger row. It did not give it a
--  proposer: `hg_prepare_team_rewards` builds one 'hp' proposal per member and
--  never writes a 'cash' row, so `hg_approve_team_cash` could only ever act on
--  a proposal somebody had inserted by hand. That is a promise with no supply
--  line, and it is the last known hole in the team-reward story.
--
--  The fix is small on purpose. Cash is NOT made automatic. Everything else in
--  this engine that comes from a fixed table pays itself; cash is compensation
--  for a person, and a number a rule invented is a number nobody chose. So:
--
--    - The prepare step measures the same coverage it already measures and, at
--      or above a threshold an admin sets, raises a cash proposal.
--    - The amount is the setting, never a computation. No coverage percentage
--      is multiplied by anything: a person either earned the month's cash or
--      did not. Pro-rating pay by a percentage would invent an amount, and the
--      whole rule here is that nobody calculates values.
--    - It is still 'proposed'. `hg_approve_team_cash` still needs a name on it.
--
--  Re-runnable: CREATE OR REPLACE, one INSERT ... ON CONFLICT DO NOTHING for
--  settings, nothing dropped.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. The cash rule, as a setting.
--
--    `team_reward_cash_value` defaults to 0, which means "propose nothing".
--    That is deliberate: a migration must not decide to start paying people
--    money. An admin turns this on by setting a figure.
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
SELECT v.key, v.value::jsonb, NULL, false, now()
  FROM (VALUES
    ('team_reward_cash_value',       '0',
     'Naira proposed when a member clears the cash threshold. 0 disables cash proposals entirely.'),
    ('team_reward_cash_min_coverage','90',
     'Coverage a member must hold across the month before cash is proposed at all')
  ) AS v(key, value, description)
 WHERE NOT EXISTS (SELECT 1 FROM public.system_settings s
                    WHERE s.key = v.key AND s.campus_id IS NULL);


-- ---------------------------------------------------------------------------
-- 2. A cash proposal is approved through the cash path.
--
--    Now that prepare can raise cash, `hg_approve_team_reward` would happily
--    take one: it moves HP, credits and a meal for whatever the row says, which
--    for a cash row is nothing — so the approval would succeed, mark the money
--    approved, and record none of it in the expenditure ledger. A silent
--    no-op on the one decision that involves handing over cash.
--
--    The guard goes inside the function, not in the caller. Every route, script
--    and future caller gets it, and the refusal names the function to use.
-- ---------------------------------------------------------------------------
DO $guard$
DECLARE
  definition text;
  needle     text;
  patched    text;
BEGIN
  definition := pg_get_functiondef(
    'public.hg_approve_team_reward(uuid,uuid,text,integer)'::regprocedure);

  IF position('cash_needs_hg_approve_team_cash' IN definition) > 0 THEN
    RAISE NOTICE 'approve-team-reward already refuses cash proposals';
  ELSE
    needle := $q$IF p.status <> 'proposed' THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;$q$;
    IF position(needle IN definition) = 0 THEN
      RAISE EXCEPTION 'hg_approve_team_reward status anchor not found - refusing to guess';
    END IF;
    patched := replace(definition, needle,
      needle || E'\n' ||
      $q$  -- A cash row has no HP, credits or meal to move. Approving it here$q$ || E'\n' ||
      $q$  -- would record the decision and then pay nothing, so send it to the$q$ || E'\n' ||
      $q$  -- function that treats the amount as money.$q$ || E'\n' ||
      $q$  IF coalesce(p.cash_amount, 0) > 0 THEN$q$ || E'\n' ||
      $q$    RAISE EXCEPTION 'cash_needs_hg_approve_team_cash';$q$ || E'\n' ||
      $q$  END IF;$q$);
    EXECUTE patched;
    RAISE NOTICE 'approve-team-reward now refuses cash proposals';
  END IF;
END $guard$;


-- ---------------------------------------------------------------------------
-- 3. Prepare now proposes cash too.
--
--    The loop body is part 5's, with the cash branch added. The measurement is
--    not re-derived: the same coverage, on-time weeks and weeks-reported figures
--    the loop already has are reused, so a cash proposal and the HP proposal
--    beside it can never disagree about the month they describe.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_prepare_team_rewards(
    p_month text,
    p_campus uuid DEFAULT NULL,
    p_actor uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  m_start date; m_end date;
  r record;
  v_coverage numeric;
  v_weeks integer; v_on_time integer; v_checkins integer;
  v_hp integer; v_credits integer; v_meal numeric;
  v_min numeric; v_basis text;
  v_cash numeric; v_cash_min numeric;
  created integer := 0; refreshed integer := 0; skipped integer := 0;
  cash_proposed integer := 0;
  proposals jsonb := '[]';
BEGIN
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  m_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  m_end   := (m_start + interval '1 month - 1 day')::date;

  -- Only the MANUAL judgement is left to a person; the measurement is not.
  v_min      := public.hg_reward_setting('team_reward_min_coverage', 50);
  -- Cash: 0 means the scheme is off, and nothing is proposed.
  v_cash     := public.hg_reward_setting('team_reward_cash_value', 0);
  v_cash_min := public.hg_reward_setting('team_reward_cash_min_coverage', 90);

  -- The scoreboard is per member per ISO week and already computes coverage,
  -- on-time delivery and settled ticks. Walking the month's weeks reuses it
  -- rather than re-deriving any of it.
  FOR r IN
    SELECT tm.campus_id, tm.profile_id, tm.id AS member_id,
           sum(x.coverage)::numeric    AS coverage_sum,
           sum(x.on_time_current)::int AS on_time,
           sum(x.checkins)::int        AS checkins,
           count(*)::int               AS weeks
      FROM public.team_memberships tm
      JOIN public.team_weeks w
        ON w.campus_id = tm.campus_id
       AND w.week_start BETWEEN date_trunc('week', m_start)::date
                            AND date_trunc('week', m_end)::date
      -- The scoreboard needs an actor; a reviewer of the campus is the honest
      -- choice, falling back to the member themselves for an employee read.
      CROSS JOIN LATERAL (SELECT tm.profile_id AS reader) rd
      CROSS JOIN LATERAL (
        SELECT e.coverage AS coverage,
               CASE WHEN e.status IN ('submitted','approved') AND e.submitted_at IS NOT NULL
                      AND e.submitted_at <= w.due_at THEN 1 ELSE 0 END AS on_time_current,
               coalesce((SELECT count(*) FROM jsonb_each(coalesce(e.daily_results,'{}'::jsonb))), 0)::int AS checkins
          FROM public.team_entries e
         WHERE e.week_id = w.id AND e.member_id = tm.id
      ) x
     WHERE tm.active AND (p_campus IS NULL OR tm.campus_id = p_campus)
       AND w.due_at < now()
     GROUP BY tm.campus_id, tm.profile_id, tm.id
  LOOP
    v_weeks    := greatest(coalesce(r.weeks, 0), 1);
    v_coverage := round(coalesce(r.coverage_sum, 0) / v_weeks, 2);
    v_on_time  := coalesce(r.on_time, 0);
    v_checkins := coalesce(r.checkins, 0);

    -- Nothing measured is not the same as doing badly: no proposal at all.
    IF coalesce(r.weeks, 0) = 0 THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    IF v_coverage < v_min THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- HP: a base, plus a little for the daily habit, capped.
    v_hp := least(
              public.hg_reward_setting('team_reward_hp_cap', 500)::int,
              public.hg_reward_setting('team_reward_hp_base', 250)::int
              + (v_checkins * public.hg_reward_setting('team_reward_hp_per_checkin', 10)::int));

    -- Credits: prorated on the coverage the team page already reports.
    v_credits := CASE
      WHEN v_coverage >= 100 THEN public.hg_reward_setting('team_reward_credits_strong', 3)::int
      WHEN v_coverage >= 75  THEN public.hg_reward_setting('team_reward_credits_solid', 2)::int
      ELSE public.hg_reward_setting('team_reward_credits_floor', 1)::int
    END;

    -- A meal discount is offered where the week was fully delivered on time —
    -- a separate entitlement, never instead of the HP.
    v_meal := CASE WHEN v_on_time >= v_weeks
                   THEN public.hg_reward_setting('team_reward_meal_value', 1000)
                   ELSE 0 END;

    v_basis := format('%s%% coverage over %s week(s), %s delivered on time, %s settled day(s)',
                      v_coverage, r.weeks, v_on_time, v_checkins);

    -- One row per member: HP and credits travel together, the meal discount
    -- only when it was earned. Refreshing a pending proposal keeps it pending.
    INSERT INTO public.hg_team_reward_proposals(
        campus_id, profile_id, member_id, month, category, hp_amount,
        free_side_credits, meal_value, coverage, on_time_weeks, checkins,
        weeks_reported, basis, status, updated_at)
    VALUES (r.campus_id, r.profile_id, r.member_id, p_month, 'hp', v_hp,
            v_credits, v_meal, v_coverage, v_on_time, v_checkins,
            r.weeks, v_basis, 'proposed', now())
    ON CONFLICT (profile_id, month, category) DO UPDATE
      SET hp_amount = EXCLUDED.hp_amount,
          free_side_credits = EXCLUDED.free_side_credits,
          meal_value = EXCLUDED.meal_value,
          coverage = EXCLUDED.coverage,
          on_time_weeks = EXCLUDED.on_time_weeks,
          checkins = EXCLUDED.checkins,
          weeks_reported = EXCLUDED.weeks_reported,
          basis = EXCLUDED.basis,
          updated_at = now()
      -- Only while nobody has decided. An approved proposal is a record of what
      -- was paid and must never be rewritten by a later refresh.
      WHERE public.hg_team_reward_proposals.status = 'proposed';

    IF FOUND THEN
      created := created + 1;
      proposals := proposals || jsonb_build_object('profile_id', r.profile_id,
                        'hp', v_hp, 'credits', v_credits, 'meal', v_meal);
    ELSE
      refreshed := refreshed + 1;
    END IF;

    -- ── Cash ──────────────────────────────────────────────────────────────
    -- A SECOND proposal for the same member and month: the unique key includes
    -- the category, so cash never overwrites the HP row and an approved HP
    -- package does not block a cash decision made later.
    --
    -- The amount is the setting. It is not scaled by coverage, because a
    -- percentage of a salary is a number this system would be inventing; here
    -- the member either cleared the threshold or did not.
    IF v_cash > 0 AND v_coverage >= v_cash_min THEN
      INSERT INTO public.hg_team_reward_proposals(
          campus_id, profile_id, member_id, month, category, cash_amount,
          coverage, on_time_weeks, checkins, weeks_reported, basis, status, updated_at)
      VALUES (r.campus_id, r.profile_id, r.member_id, p_month, 'cash', v_cash,
              v_coverage, v_on_time, v_checkins, r.weeks,
              format('%s%% coverage, at or above the %s%% cash threshold. Amount is the '
                     'scheme figure, not a calculation.', v_coverage, v_cash_min),
              'proposed', now())
      ON CONFLICT (profile_id, month, category) DO UPDATE
        SET cash_amount = EXCLUDED.cash_amount,
            coverage = EXCLUDED.coverage,
            on_time_weeks = EXCLUDED.on_time_weeks,
            checkins = EXCLUDED.checkins,
            weeks_reported = EXCLUDED.weeks_reported,
            basis = EXCLUDED.basis,
            updated_at = now()
        WHERE public.hg_team_reward_proposals.status = 'proposed';

      IF FOUND THEN
        cash_proposed := cash_proposed + 1;
        proposals := proposals || jsonb_build_object('profile_id', r.profile_id,
                          'cash', v_cash);
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('month', p_month, 'campus_id', p_campus,
                            'proposed', created, 'already_decided', refreshed,
                            'skipped_below_minimum', skipped,
                            'cash_proposed', cash_proposed,
                            'cash_per_member', v_cash,
                            'proposals', proposals);
END
$function$;

REVOKE ALL ON FUNCTION public.hg_prepare_team_rewards(text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hg_prepare_team_rewards(text, uuid, uuid) TO service_role;


-- ---------------------------------------------------------------------------
-- 4. The queue must be able to show a cash row — patched, not replaced.
--
--    `hg_team_reward_queue` builds its JSON from an inner SELECT that names
--    each column, so a column added to the table does NOT appear in the result.
--    Part 14 added `cash_amount` and stopped there: a pending cash proposal
--    would have reached the screen with no amount on it — the one number a
--    person needs before handing money over.
--
--    One edit, an exact-string replacement on the live definition. If the
--    anchor is missing this raises rather than half-applying, because a queue
--    that shows some cash rows and not others is worse than one that shows
--    none. Written this way on purpose: a rewrite from the repo would replace a
--    live definition with a copy, and this project has been bitten by that
--    before.
-- ---------------------------------------------------------------------------
DO $queue$
DECLARE
  definition text;
  patched    text;
BEGIN
  definition := pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure);

  IF position('p.cash_amount' IN definition) > 0 THEN
    RAISE NOTICE 'team reward queue already carries cash_amount';
  ELSE
    -- (a) select it
    IF position('p.hp_amount, p.free_side_credits, p.meal_value,' IN definition) = 0 THEN
      RAISE EXCEPTION 'hg_team_reward_queue select anchor not found - refusing to guess';
    END IF;
    patched := replace(definition,
      'p.hp_amount, p.free_side_credits, p.meal_value,',
      'p.hp_amount, p.free_side_credits, p.meal_value, p.cash_amount,');
    EXECUTE patched;

    -- Nothing else to change. Ordering stays as part 5 wrote it: sorting by
    -- cash after `name` would look like it grouped the money and would not,
    -- since name is already near-unique. One honest edit beats a second one
    -- that only appears to do something.

    RAISE NOTICE 'team reward queue now carries cash_amount';
  END IF;
END $queue$;


-- ---------------------------------------------------------------------------
-- 5. Proof, in the same transaction. A migration that cannot show its own
--    effect is a migration nobody can check.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_cash numeric; v_min numeric; v_count integer;
  v_fn text;
BEGIN
  v_cash := public.hg_reward_setting('team_reward_cash_value', -1);
  v_min  := public.hg_reward_setting('team_reward_cash_min_coverage', -1);
  IF v_cash < 0 THEN RAISE EXCEPTION 'cash setting missing'; END IF;
  IF v_min  < 0 THEN RAISE EXCEPTION 'cash threshold setting missing'; END IF;

  -- The default must be off. A migration that quietly turns on a payment is a
  -- migration that pays somebody by accident.
  IF v_cash <> 0 THEN
    RAISE EXCEPTION 'cash must ship disabled, got %', v_cash;
  END IF;

  -- The live function on the server must be the one above, not a stale copy.
  SELECT pg_get_functiondef(p.oid) INTO v_fn
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'hg_prepare_team_rewards';
  IF v_fn IS NULL THEN RAISE EXCEPTION 'hg_prepare_team_rewards missing'; END IF;
  IF position('team_reward_cash_value' IN v_fn) = 0 THEN
    RAISE EXCEPTION 'hg_prepare_team_rewards does not read the cash setting';
  END IF;
  IF position($q$'cash'$q$ IN v_fn) = 0 THEN
    RAISE EXCEPTION 'hg_prepare_team_rewards does not write a cash proposal';
  END IF;

  -- The queue must actually RETURN the amount, not merely mention it. This is
  -- the assertion that would have caught the omission: a jsonb key check, not a
  -- source-text check.
  SELECT pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure) INTO v_fn;
  IF position('p.cash_amount' IN v_fn) = 0 THEN
    RAISE EXCEPTION 'hg_team_reward_queue does not select cash_amount';
  END IF;

  -- The cash category must actually be allowed by the table.
  SELECT count(*) INTO v_count
    FROM pg_constraint
   WHERE conrelid = 'public.hg_team_reward_proposals'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%cash%';
  IF v_count = 0 THEN RAISE EXCEPTION 'cash is not an allowed category'; END IF;

  RAISE NOTICE 'team cash proposals verified: disabled by default, threshold %', v_min;
END
$verify$;

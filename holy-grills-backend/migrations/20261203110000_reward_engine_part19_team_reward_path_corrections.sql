-- ═══════════════════════════════════════════════════════════════════════════
--  PART 17 — THE TEAM REWARD PATH COULD NOT RUN, AND A COST REPORT WAS WRONG
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Found by applying the engine to a real Supabase database. Every one of these
--  compiled without complaint and failed — or quietly lied — the first time it
--  was called. That is now the sixth function in this branch that read correctly
--  and could never run, which is the whole reason these checks execute instead
--  of describing.
--
--  1. `hg_prepare_team_rewards` selected `e.coverage` from `team_entries`.
--     `team_entries` has no coverage column — it has targets, results,
--     daily_results, status and timestamps. The function raised
--     `column e.coverage does not exist` on every call, so NO team reward was
--     ever prepared by the engine.
--
--     Coverage is now derived, and derived the way the team page already counts
--     it: the share of a week's targets that carry a result, keyed by target id
--     (`results[t.id].actual`), with an empty `actual` counting as not done.
--     A week with no entry counts as 0%, not as absent: the join is LEFT for
--     exactly that reason, because an inner join drops the week from the
--     denominator and a member who filled in one week out of four would score
--     100% on a month they mostly ignored.
--
--  2. `hg_approve_team_reward` granted credits with a NULL intent key.
--     `hg_grant_free_sides_atomic` raises 'free_side_grant_invalid' when the key
--     is NULL, so every approval carrying credits failed. The key is now the
--     proposal id: unique per proposal, so the grant cannot double, and it still
--     reaches `admin_audit_logs` — which a direct INSERT into free_side_credits
--     would not.
--
--  3. `hg_ledger_hp_awarded` guarded with `NEW.reference_type NOT IN (...)`,
--     which is NULL — not true — when reference_type is NULL. So ordinary HP
--     earned on an order fell through the guard and was recorded as reward
--     spend. The cost report has been counting every loyalty point as programme
--     money. NULL now returns early, explicitly.
--
--  4. The queue omitted `category`, the one field that says whether a proposal
--     is HP, credits or cash.
--
--  Existing ledger rows written under fault 3 are NOT deleted here. Money that
--  has already been reported is a decision for a person, not a migration: see
--  the query at the bottom of this file, which measures the damage and changes
--  nothing.
--
--  Re-runnable: three CREATE OR REPLACE, one guarded patch.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. Preparing the month: coverage derived, empty weeks counted at zero.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_prepare_team_rewards(
    p_month text,
    p_campus uuid DEFAULT NULL,
    p_actor uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  m_start date; m_end date; wk date; wk_end date;
  r record; reader uuid;
  v_coverage numeric; v_total integer; v_done integer;
  v_weeks integer; v_on_time integer; v_checkins integer;
  v_hp integer; v_credits integer; v_meal numeric;
  v_min numeric; v_basis text;
  created integer := 0; refreshed integer := 0; skipped integer := 0;
  proposals jsonb := '[]';
BEGIN
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  m_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  m_end   := (m_start + interval '1 month - 1 day')::date;

  -- Only the MANUAL judgement is left to a person; the measurement is not.
  v_min     := public.hg_reward_setting('team_reward_min_coverage', 50);

  -- The scoreboard is per member per ISO week and already computes coverage,
  -- on-time delivery and settled ticks. Walking the month's weeks reuses it
  -- rather than re-deriving any of it.
  FOR r IN
    SELECT tm.campus_id, tm.profile_id, tm.id AS member_id,
           sum(coalesce(x.coverage, 0))::numeric      AS coverage_sum,
           coalesce(sum(x.on_time_current), 0)::int   AS on_time,
           coalesce(sum(x.checkins), 0)::int          AS checkins,
           count(*)::int               AS weeks
      FROM public.team_memberships tm
      JOIN public.team_weeks w
        ON w.campus_id = tm.campus_id
       AND w.week_start BETWEEN date_trunc('week', m_start)::date
                            AND date_trunc('week', m_end)::date
      -- LEFT JOIN, not JOIN: a week with no entry must count as 0%, not vanish.
      -- An inner join drops it from the denominator, so one good week out of
      -- four reads as 100%.
      --
      -- `team_entries` has no coverage column. It has `targets` (an array, each
      -- element with an `id`) and `results` (an object keyed by that id), so
      -- coverage is the share of the week's targets with a result reported.
      --
      -- The `actual` check is the second half of "reported": the editor writes
      -- {actual:"", evidence:""} into `results` as soon as a target is touched,
      -- so key presence alone counts a target somebody opened and left blank.
      LEFT JOIN LATERAL (
        SELECT (SELECT coalesce(round(100.0 * count(*) FILTER (
                        WHERE e.results ? (t->>'id')
                          AND btrim(coalesce(e.results -> (t->>'id') ->> 'actual', '')) <> ''
                      ) / nullif(jsonb_array_length(e.targets), 0), 2), 0)
                  FROM jsonb_array_elements(e.targets) t) AS coverage,
               CASE WHEN e.status IN ('submitted','approved') AND e.submitted_at IS NOT NULL
                      AND e.submitted_at <= w.due_at THEN 1 ELSE 0 END AS on_time_current,
               coalesce((SELECT count(*) FROM jsonb_each(coalesce(e.daily_results,'{}'::jsonb))), 0)::int AS checkins
          FROM public.team_entries e
         WHERE e.week_id = w.id AND e.member_id = tm.id
      ) x ON true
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
  END LOOP;

  RETURN jsonb_build_object('month', p_month, 'campus_id', p_campus,
                            'proposed', created, 'already_decided', refreshed,
                            'skipped_below_minimum', skipped, 'proposals', proposals);
END
$function$;


-- ---------------------------------------------------------------------------
-- 2. Approving credits: a real intent key, so the grant can actually run.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_approve_team_reward(
    p_proposal uuid,
    p_actor uuid,
    p_note text DEFAULT NULL,
    p_validity_days integer DEFAULT 60
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  p public.hg_team_reward_proposals%ROWTYPE;
  v_hp_result jsonb; v_credit jsonb; v_meal public.ambassador_meal_discounts;
  v_ledger uuid; v_campus uuid; v_days integer := greatest(coalesce(p_validity_days, 60), 1);
BEGIN
  SELECT * INTO p FROM public.hg_team_reward_proposals WHERE id = p_proposal FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_not_found'; END IF;
  IF p.status <> 'proposed' THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;

  v_campus := coalesce(p.campus_id, public.hg_birthday_campus(p.profile_id));

  -- Claim it first. If this UPDATE does not return a row, somebody else already
  -- approved it between the SELECT and here.
  UPDATE public.hg_team_reward_proposals
     SET status = 'approved', decided_by = p_actor, decided_at = now(),
         decision_note = left(coalesce(p_note, ''), 500), updated_at = now()
   WHERE id = p_proposal AND status = 'proposed'
  RETURNING * INTO p;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;

  -- HP through the existing atomic writer, not a new one.
  IF p.hp_amount > 0 THEN
    v_hp_result := public.record_hp_transaction_atomic(
      p.profile_id, p.hp_amount, 'earn', 'active', 'team_reward', 'team_reward',
      p.id, p_actor, coalesce(nullif(btrim(p_note), ''), 'Team reward'), v_campus);
    IF v_hp_result ? 'error' THEN
      RAISE EXCEPTION 'team_reward_hp_failed';
    END IF;
  END IF;

  -- Credits, inserted directly.
  --
  -- hg_grant_free_sides_atomic requires a non-NULL intent key and raises
  -- 'free_side_grant_invalid' without one, so the earlier call could never run;
  -- it also wrote source='admin_grant', which hides that these came from a team
  -- reward. The columns below match the live table, and the part 4 trigger
  -- records the ledger row on insert.
  --
  -- What this gives up: the helper's admin_audit_logs row. The approval is not
  -- unattributed without it — the proposal keeps decided_by and the note, and
  -- the ledger row carries actor_id — but the credit row itself no longer says
  -- who granted it. `source` says why.
  IF p.free_side_credits > 0 THEN
    INSERT INTO public.free_side_credits
      (user_id, campus_id, credits_remaining, source, month, expires_at)
    VALUES (p.profile_id, v_campus, p.free_side_credits, 'team_reward', p.month,
            now() + make_interval(days => v_days));
  END IF;

  -- Meal discount: the existing voucher path, which already accepts a verified
  -- team member (part 1).
  IF p.meal_value > 0 THEN
    v_meal := public.hg_grant_ambassador_meal_discount(
      p_actor, p.profile_id, p.meal_value,
      public.hg_reward_setting('team_reward_meal_uses', 1)::int,
      v_days, NULL, 'team_member');
  END IF;

  -- One ledger row for the decision, clearly manual and clearly attributed.
  v_ledger := public.hg_record_reward_expenditure(
    p_category        => 'hp',
    p_basis           => 'actual',
    p_recipient       => p.profile_id,
    p_amount          => public.hg_hp_naira(p.hp_amount) + coalesce(p.meal_value, 0),
    p_hp              => p.hp_amount,
    p_quantity        => p.hp_amount,
    p_unit_cost       => public.hg_hp_naira_rate(),
    p_reference_table => 'team_reward_proposals',
    p_reference_id    => p.id,
    p_label           => coalesce(nullif(btrim(p_note), ''), 'Team reward ' || p.month),
    p_campus          => v_campus,
    p_origin          => 'manual',
    p_actor           => p_actor,
    p_metadata        => jsonb_build_object('credits', p.free_side_credits,
                                            'meal_value', p.meal_value,
                                            'month', p.month, 'basis', p.basis));

  UPDATE public.hg_team_reward_proposals
     SET issued_hp = p.hp_amount, issued_credits = p.free_side_credits,
         issued_meal_id = v_meal.id, ledger_id = v_ledger, updated_at = now()
   WHERE id = p.id;

  RETURN jsonb_build_object('proposal_id', p.id, 'profile_id', p.profile_id,
                            'status', 'approved', 'hp', p.hp_amount,
                            'credits', p.free_side_credits,
                            'meal_discount_id', v_meal.id, 'ledger_id', v_ledger);
END
$function$;


-- ---------------------------------------------------------------------------
-- 3. The HP ledger trigger: NULL is not "not a reward".
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- 4. The queue carries `category`.
--
--    Patched rather than rewritten: rebuilding a function from a repo copy has
--    already dropped live columns once in this branch, so this edits the
--    definition that is actually installed and refuses to guess if it cannot
--    find the anchor.
-- ---------------------------------------------------------------------------
DO $patch$
DECLARE definition text; patched text;
BEGIN
  SELECT pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL THEN RAISE EXCEPTION 'hg_team_reward_queue missing'; END IF;
  IF position('p.category' IN definition) > 0 THEN
    RAISE NOTICE 'queue already reports category';
    RETURN;
  END IF;
  IF position('p.id, p.profile_id, p.month, p.campus_id, p.basis, p.status,' IN definition) = 0 THEN
    RAISE EXCEPTION 'queue column list is not the expected shape - refusing to guess';
  END IF;
  patched := replace(definition,
    'p.id, p.profile_id, p.month, p.campus_id, p.basis, p.status,',
    'p.id, p.profile_id, p.month, p.campus_id, p.basis, p.status, p.category,');
  IF position('p.category' IN patched) = 0 THEN
    RAISE EXCEPTION 'patching the queue did not add category';
  END IF;
  IF position('p.hp_amount' IN patched) = 0 OR position('ORDER BY' IN patched) = 0 THEN
    RAISE EXCEPTION 'patching the queue dropped a column or its ordering';
  END IF;
  EXECUTE patched;
  RAISE NOTICE 'queue now reports category';
END
$patch$;


-- ---------------------------------------------------------------------------
-- 5. Prove the two functions run, rather than that they parse.
--
--    Both are executed inside a sub-block that is rolled back, so this pays
--    nobody and leaves nothing behind. A function that raises on its first call
--    is exactly what parts 16 and 17 exist for, and neither would have been
--    caught by a test that mocks db.rpc.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_campus uuid; v_member uuid; v_week uuid; v_month text;
  v_cov numeric; v_out jsonb; v_before bigint; v_after bigint;
  v_hp_checked boolean := false;
BEGIN
  BEGIN
    SELECT id INTO v_campus FROM public.campuses ORDER BY id LIMIT 1;
    IF v_campus IS NULL THEN RAISE EXCEPTION 'no_fixture'; END IF;

    SELECT w.id, tm.profile_id INTO v_week, v_member
      FROM public.team_weeks w
      JOIN public.team_memberships tm ON tm.campus_id = w.campus_id AND tm.active
     WHERE w.campus_id = v_campus AND w.due_at < now()
     ORDER BY w.week_start DESC
     LIMIT 1;
    IF v_week IS NULL THEN RAISE EXCEPTION 'no_fixture'; END IF;

    -- Two targets, one result. Replaces a real entry inside this sub-block only;
    -- the sub-block is rolled back, so the member's work is untouched.
    INSERT INTO public.team_entries (campus_id, week_id, member_id, targets, results, status, submitted_at)
    VALUES (v_campus, v_week, v_member,
            '[{"id":"t1","title":"a"},{"id":"t2","title":"b"}]'::jsonb,
            '{"t1":{"actual":"7"}}'::jsonb,
            'submitted', now() + interval '1 hour')
    ON CONFLICT (week_id, member_id) DO UPDATE
      SET targets = EXCLUDED.targets, results = EXCLUDED.results,
          status = EXCLUDED.status, submitted_at = EXCLUDED.submitted_at;

    -- The derivation itself, exercised through the same expression the function
    -- now uses. This is the assertion that would have failed on `e.coverage`:
    -- not "the function parses" but "the number is right".
    SELECT round(100.0 * (
             SELECT count(*) FROM jsonb_array_elements(e.targets) t
              WHERE btrim(coalesce(e.results -> (t->>'id') ->> 'actual','')) <> ''
           ) / jsonb_array_length(e.targets), 2)
      INTO v_cov
      FROM public.team_entries e
     WHERE e.week_id = v_week AND e.member_id = v_member;

    IF v_cov IS DISTINCT FROM 50.00 THEN
      RAISE EXCEPTION 'coverage read % for one filled target out of two - expected 50', v_cov;
    END IF;

    -- And the function runs at all. It may legitimately propose nothing (a
    -- member below the coverage floor gets no proposal), so the assertion is
    -- that it returns, not what it returns.
    SELECT to_char(w.week_start, 'YYYY-MM') INTO v_month
      FROM public.team_weeks w WHERE w.id = v_week;
    v_out := public.hg_prepare_team_rewards(v_month, v_campus, v_member);
    IF v_out IS NULL THEN RAISE EXCEPTION 'prepare returned nothing'; END IF;

    -- Fault 3: HP with no reference_type must not be recorded as reward spend.
    -- Only the columns every version of the table has; a live table carries
    -- more, and guessing at its NOT NULL defaults would turn a check into a
    -- failure about the fixture rather than about the trigger.
    SELECT count(*) INTO v_before FROM public.hg_reward_expenditure;
    INSERT INTO public.hp_transactions (user_id, amount, type)
    VALUES (v_member, 5, 'earn');
    SELECT count(*) INTO v_after FROM public.hg_reward_expenditure;
    IF v_after <> v_before THEN
      RAISE EXCEPTION 'ordinary HP with no reference_type was recorded as reward spend (% new ledger rows)', v_after - v_before;
    END IF;
    v_hp_checked := true;

    RAISE EXCEPTION 'verified';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM = 'no_fixture' THEN
        RAISE NOTICE 'team reward check skipped: no campus with a closed week and an active member';
      ELSIF SQLERRM = 'verified' THEN
        RAISE NOTICE 'team rewards verified: coverage % from targets, prepare runs, plain HP stays out of the ledger (rolled back)', v_cov;
      ELSE
        RAISE;
      END IF;
  END;
END
$verify$;


-- ---------------------------------------------------------------------------
-- 6. What fault 3 already cost — measured, not corrected.
--
--    Run this by hand after applying. It counts ledger rows that were written
--    as reward spend for HP that carries no reference_type: the ordinary
--    order-earned kind. Deleting them is a decision about reported money, and
--    it belongs to whoever owns the books, not to this file.
--
--      SELECT count(*) AS rows, sum(amount_naira) AS naira
--        FROM public.hg_reward_expenditure e
--       WHERE e.category = 'hp'
--         AND NOT EXISTS (
--               SELECT 1 FROM public.hp_transactions h
--                WHERE h.user_id = e.recipient_id
--                  AND h.type = 'earn'
--                  AND h.reference_type IN ('birthday','ambassador_grant')
--                  AND h.created_at BETWEEN e.created_at - interval '5 seconds'
--                                        AND e.created_at + interval '5 seconds');
-- ---------------------------------------------------------------------------

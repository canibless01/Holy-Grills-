-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 7 — TEAM REWARDS: PREPARE, APPROVE, RECORD
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Team rewards reuse what the team workspace already measures (weekly entries,
--  on-time delivery, daily ticks). Nothing here rebuilds a KPI, a page or a
--  ledger: it adds a proposal record on top of the existing scoreboard and
--  hands the approved result to the existing grant functions.
--
--  THE SHAPE, and why it is shaped this way:
--
--    prepare   hg_prepare_team_rewards(month)   automatic
--              Reads the scoreboard, proposes an amount per member, writes a
--              'proposed' row. Proposing costs nothing and commits nothing.
--
--    approve   hg_approve_team_reward(id)       a person, always
--              The ONLY step that moves money. It issues through the existing
--              grant path (HP / free side credits / meal discount), records the
--              expenditure ledger row with origin = 'manual' and the approver's
--              id, and stores what was issued.
--
--    decline   hg_decline_team_reward(id)       a person
--              Keeps the proposal for the record. A declined proposal is not
--              deleted, because "we considered this and said no" is a fact
--              somebody will ask about.
--
--  A proposal is never auto-approved, and a second approval is refused: the
--  status transition is guarded inside the function so a double click, a retry,
--  or two admins with the same screen open cannot pay twice.
--
--  Re-runnable: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE, nothing dropped.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. The proposal record.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hg_team_reward_proposals (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id         uuid REFERENCES public.campuses(id),
  profile_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_id         uuid,
  month             text NOT NULL,
  -- hp | free_side | meal_discount
  category          text NOT NULL DEFAULT 'hp'
                      CHECK (category IN ('hp', 'free_side', 'meal_discount')),
  hp_amount         integer NOT NULL DEFAULT 0 CHECK (hp_amount >= 0),
  free_side_credits integer NOT NULL DEFAULT 0 CHECK (free_side_credits >= 0),
  meal_value        numeric(12,2) NOT NULL DEFAULT 0 CHECK (meal_value >= 0),
  -- What the existing team workspace already measured. Copied, not recomputed:
  -- the proposal must show the reading it was based on, even if the entry is
  -- later edited.
  coverage          numeric(5,2) NOT NULL DEFAULT 0,
  on_time_weeks     integer NOT NULL DEFAULT 0,
  checkins          integer NOT NULL DEFAULT 0,
  weeks_reported    integer NOT NULL DEFAULT 0,
  basis             text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'proposed'
                      CHECK (status IN ('proposed', 'approved', 'declined', 'voided')),
  decided_by        uuid REFERENCES public.profiles(id),
  decided_at        timestamptz,
  decision_note     text,
  -- What was actually issued, once approved.
  issued_hp         integer NOT NULL DEFAULT 0,
  issued_credits    integer NOT NULL DEFAULT 0,
  issued_meal_id    uuid,
  ledger_id         uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  -- One live proposal per member per month. Re-preparing updates the pending
  -- one instead of stacking a second claim on the same performance.
  UNIQUE (profile_id, month, category)
);
CREATE INDEX IF NOT EXISTS idx_hg_team_reward_status
  ON public.hg_team_reward_proposals (status, month);
CREATE INDEX IF NOT EXISTS idx_hg_team_reward_campus
  ON public.hg_team_reward_proposals (campus_id, month);

ALTER TABLE public.hg_team_reward_proposals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hg_team_reward_proposals_service ON public.hg_team_reward_proposals;
CREATE POLICY hg_team_reward_proposals_service ON public.hg_team_reward_proposals
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.hg_team_reward_proposals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hg_team_reward_proposals TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The rates the proposal is built from. Settings, so the offer can move
--    without a migration.
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
SELECT v.key, v.value::jsonb, NULL, false, now()
  FROM (VALUES
    ('team_reward_hp_base',        '250',  'HP for a member who reported every expected week on time'),
    ('team_reward_hp_per_checkin', '10',   'Extra HP per settled daily tick'),
    ('team_reward_hp_cap',         '500',  'Ceiling on the automatic HP proposal'),
    ('team_reward_credits_strong', '3',    'Free side credits for full coverage'),
    ('team_reward_credits_solid',  '2',    'Free side credits for at least 75% coverage'),
    ('team_reward_credits_floor',  '1',    'Free side credits for at least 50% coverage'),
    ('team_reward_meal_value',     '1000', 'Meal discount face value, when lunch was on us'),
    ('team_reward_meal_uses',      '1',    'Meal discount uses'),
    ('team_reward_min_coverage',   '50',   'Below this coverage, no proposal is made at all')
  ) AS v(key, value, description)
 WHERE NOT EXISTS (SELECT 1 FROM public.system_settings s
                    WHERE s.key = v.key AND s.campus_id IS NULL);

CREATE OR REPLACE FUNCTION public.hg_reward_setting(p_key text, p_default numeric)
RETURNS numeric
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(
    (SELECT (value #>> '{}')::numeric FROM public.system_settings
      WHERE key = p_key AND campus_id IS NULL LIMIT 1),
    p_default);
$function$;

-- ---------------------------------------------------------------------------
-- 3. PREPARE. Reads the existing scoreboard; proposes; commits nothing.
--    Safe to re-run: a still-pending proposal is refreshed, an approved or
--    declined one is left exactly as it is.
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
-- 4. APPROVE. The only step that moves money.
--    Guarded: only a 'proposed' row can be approved, and the guard lives inside
--    the UPDATE so two approvals racing cannot both succeed.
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

CREATE OR REPLACE FUNCTION public.hg_decline_team_reward(
    p_proposal uuid, p_actor uuid, p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE p public.hg_team_reward_proposals%ROWTYPE;
BEGIN
  UPDATE public.hg_team_reward_proposals
     SET status = 'declined', decided_by = p_actor, decided_at = now(),
         decision_note = left(coalesce(p_note, ''), 500), updated_at = now()
   WHERE id = p_proposal AND status = 'proposed'
  RETURNING * INTO p;
  IF NOT FOUND THEN
    -- Declined proposals are kept on purpose: "we considered this and said no"
    -- is a fact somebody will ask about.
    RAISE EXCEPTION 'proposal_not_pending';
  END IF;
  RETURN jsonb_build_object('proposal_id', p.id, 'status', 'declined');
END
$function$;

-- ---------------------------------------------------------------------------
-- 5. The queue the admin screen reads.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_team_reward_queue(p_month text, p_campus uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.status, x.coverage DESC, x.name), '[]')
    FROM (
      SELECT p.id, p.profile_id, p.month, p.campus_id, p.basis, p.status,
             -- category is what the screen groups by: HP, credits and cash are
             -- different promises, and without it a cash row was only
             -- distinguishable by its amounts.
             p.category,
             p.hp_amount, p.free_side_credits, p.meal_value,
             p.coverage, p.on_time_weeks, p.checkins, p.weeks_reported,
             p.decided_at, p.decision_note, p.issued_hp, p.issued_credits,
             p.issued_meal_id, p.ledger_id,
             coalesce(nullif(btrim(pr.nickname), ''), pr.full_name, 'Team member') AS name,
             pr.role::text AS role
        FROM public.hg_team_reward_proposals p
        JOIN public.profiles pr ON pr.id = p.profile_id
       WHERE p.month = p_month
         AND (p_campus IS NULL OR p.campus_id = p_campus)
    ) x;
$function$;

REVOKE ALL ON FUNCTION public.hg_reward_setting(text, numeric), public.hg_prepare_team_rewards(text, uuid, uuid),
              public.hg_approve_team_reward(uuid, uuid, text, integer), public.hg_decline_team_reward(uuid, uuid, text),
              public.hg_team_reward_queue(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_reward_setting(text, numeric), public.hg_prepare_team_rewards(text, uuid, uuid),
              public.hg_approve_team_reward(uuid, uuid, text, integer), public.hg_decline_team_reward(uuid, uuid, text),
              public.hg_team_reward_queue(text, uuid)
  TO service_role;

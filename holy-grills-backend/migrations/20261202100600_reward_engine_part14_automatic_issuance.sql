-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 12 — THE PACKAGE PAYS ITSELF
-- ═══════════════════════════════════════════════════════════════════════════
--
--  WHAT WAS WRONG
--    Part 9 decided what each grade is worth and then stopped: "Nothing here
--    issues anything. Prepare writes down what is owed." Every reward therefore
--    waited for a person to click, and an ambassador whose month was already
--    measured, graded and priced still had nothing in their account.
--
--  WHAT THIS PART CHANGES
--    Once a month is graded, the standard package posts itself. The admin does
--    not press anything, and cannot forget.
--
--    This is a reversal of part 9's rule, made deliberately and narrowly:
--
--      FIXED-RULE rewards issue automatically.
--        • the standard package for the computed grade
--        • the video milestone for the recorded video count
--      Their amounts come from tables (ambassador_level_packages, the video
--      steps). Nothing is chosen by a person, so nothing needs naming.
--
--      DISCRETIONARY acts still need a named admin and a reason.
--        • exceptional recognition (Best Creative, Outstanding Contribution)
--        • any adjustment to an automatic amount
--        • any manual grant at all
--      These already require an actor and a note; that is unchanged.
--
--  HOW "ISSUED BY" IS ANSWERED WHEN NOBODY PRESSED ANYTHING
--    ambassador_grants.issued_by is NOT NULL and references a real admin, on
--    purpose: a reward with nobody behind it is a reward nobody can be asked
--    about. The automatic path records the admin who ran the grading run -
--    hg_apply_monthly_scores' p_actor, which is the account that triggered the
--    evaluation - NOT NULL for automatic grants. The grant's `source` says
--    'monthly_review' or 'video_milestone', so a reader can tell instantly
--    which grants a person chose and which the rule chose.
--
--  WHY A RE-RUN CANNOT PAY TWICE
--    Three independent guards, because this is money:
--      1. The unique index on (ambassador, month, category, source) from part 11.
--      2. A deterministic idempotency_key per ambassador/month/part, so even a
--         racing duplicate collapses onto one row.
--      3. An explicit existence check before issuing, so the common case is a
--         clean skip rather than a caught unique violation.
--
--  NOT REINTRODUCED
--    Nothing here reads a lifetime total, a streak, or a tier. The only inputs
--    are this month's score, this month's grade, and this month's video count.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. A stable key for an automatic grant.
--    Deterministic on purpose: two runs in the same millisecond produce the
--    same key, so the second one is an idempotent read of the first.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_auto_grant_key(
    p_ambassador uuid, p_month text, p_category text, p_source text
) RETURNS text
LANGUAGE sql IMMUTABLE
AS $function$
  SELECT 'auto:' || p_source || ':' || p_category || ':' || p_month || ':' || p_ambassador::text;
$function$;

COMMENT ON FUNCTION public.hg_auto_grant_key(uuid, text, text, text) IS
  'Deterministic idempotency key for a fixed-rule grant. Same inputs, same key, so a re-run cannot pay twice.';


-- ---------------------------------------------------------------------------
-- 2. Issue one month's fixed-rule rewards.
--
--    Idempotent by construction: safe to call on every grading run, and safe to
--    call twice in a row. Returns what was issued and what was already there
--    rather than raising, because "already paid" is a normal outcome, not an
--    error.
--
--    p_actor is the admin who triggered the run. It is recorded on the grant so
--    a reward always has somebody answerable behind it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_issue_monthly_package(
    p_ambassador uuid,
    p_month      text,
    p_actor      uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_review     public.ambassador_monthly_reviews%ROWTYPE;
    v_package    jsonb;
    v_videos     jsonb;
    v_found      boolean;
    v_issued     jsonb := '[]'::jsonb;
    v_skipped    jsonb := '[]'::jsonb;
    v_result     jsonb;
    v_cat        text;
    v_amount     numeric;
    v_uses       integer;
    v_days       integer;
    v_label      text;
BEGIN
    IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

    SELECT * INTO v_review FROM public.ambassador_monthly_reviews
     WHERE ambassador_id = p_ambassador AND month = p_month;
    IF NOT FOUND THEN RAISE EXCEPTION 'review_not_found'; END IF;

    -- An ambassador who has left the programme is not paid for a month they
    -- did not work, even if a stale review row survives.
    IF NOT EXISTS (SELECT 1 FROM public.ambassadors
                    WHERE profile_id = p_ambassador AND status = 'active') THEN
        RETURN jsonb_build_object('issued', '[]'::jsonb, 'skipped', '[]'::jsonb,
                                  'reason', 'not_active');
    END IF;

    -- ── The standard package ────────────────────────────────────────────────
    -- 'none' is a real answer: 0-19 records the score and pays nothing. The
    -- package row for 'none' is all zeroes and is skipped explicitly rather
    -- than "issued at zero", so no empty grant rows appear in any report.
    v_package := public.hg_ambassador_level_package(p_ambassador, coalesce(v_review.level, 'none'));

    IF coalesce(v_review.level, 'none') = 'none' THEN
        v_skipped := v_skipped || jsonb_build_object('source', 'monthly_review', 'reason', 'level_none');
    ELSIF NOT (v_package->>'found')::boolean THEN
        v_skipped := v_skipped || jsonb_build_object('source', 'monthly_review', 'reason', 'no_package_configured');
    ELSE
        v_days := coalesce((v_package->>'validity_days')::integer, 60);

        FOR v_cat, v_amount, v_uses, v_label IN
            SELECT * FROM (VALUES
                ('hp',            (v_package->>'hp_amount')::numeric,    1,                         'Monthly package — HP'),
                ('free_side',     (v_package->>'free_sides')::numeric,   1,                         'Monthly package — free sides'),
                ('meal_discount', (v_package->>'meal_discount')::numeric, 1,                        'Monthly package — meal discount')
            ) AS t(cat, amount, uses, label)
        LOOP
            -- A zero component is not a reward. Skip it so the ledger and the
            -- grant list never show "granted 0 of something".
            IF coalesce(v_amount, 0) <= 0 THEN
                CONTINUE;
            END IF;

            -- Guard 3: the clean, common case.
            IF EXISTS (SELECT 1 FROM public.ambassador_grants
                        WHERE ambassador_id = p_ambassador AND month = p_month
                          AND reward_category = v_cat AND source = 'monthly_review'
                          AND duplicate_override = false) THEN
                v_skipped := v_skipped || jsonb_build_object(
                    'source', 'monthly_review', 'category', v_cat, 'reason', 'already_issued');
                CONTINUE;
            END IF;

            v_result := public.hg_issue_ambassador_grant_atomic(
                p_actor, p_ambassador, v_cat, v_amount, p_month, v_label,
                v_days, v_uses, 'monthly_review', NULL, false,
                public.hg_auto_grant_key(p_ambassador, p_month, v_cat, 'monthly_review'));

            -- The function signals a duplicate by returning an error object
            -- rather than raising, so both outcomes are handled identically.
            IF v_result ? 'error' THEN
                v_skipped := v_skipped || jsonb_build_object(
                    'source', 'monthly_review', 'category', v_cat, 'reason', v_result->>'error');
            ELSE
                v_issued := v_issued || jsonb_build_object(
                    'source', 'monthly_review', 'category', v_cat, 'amount', v_amount,
                    'grant_id', v_result->>'id');
            END IF;
        END LOOP;
    END IF;

    -- ── The video milestone ─────────────────────────────────────────────────
    -- The count is entered by an admin; the amount is looked up from the step
    -- table. Nothing is multiplied out on screen, and re-recording a count
    -- corrects the row instead of stacking a second reward.
    v_videos := public.hg_ambassador_video_reward(p_ambassador, p_month);
    IF coalesce((v_videos->>'hp')::numeric, 0) > 0 THEN
        IF EXISTS (SELECT 1 FROM public.ambassador_grants
                    WHERE ambassador_id = p_ambassador AND month = p_month
                      AND reward_category = 'hp' AND source = 'video_milestone'
                      AND duplicate_override = false) THEN
            v_skipped := v_skipped || jsonb_build_object(
                'source', 'video_milestone', 'reason', 'already_issued');
        ELSE
            v_result := public.hg_issue_ambassador_grant_atomic(
                p_actor, p_ambassador, 'hp', (v_videos->>'hp')::numeric, p_month,
                format('Video milestone — %s video(s)', coalesce(v_videos->>'videos', '0')),
                60, 1, 'video_milestone', NULL, false,
                public.hg_auto_grant_key(p_ambassador, p_month, 'hp', 'video_milestone'));
            IF v_result ? 'error' THEN
                v_skipped := v_skipped || jsonb_build_object(
                    'source', 'video_milestone', 'reason', v_result->>'error');
            ELSE
                v_issued := v_issued || jsonb_build_object(
                    'source', 'video_milestone', 'category', 'hp',
                    'amount', (v_videos->>'hp')::numeric, 'grant_id', v_result->>'id');
            END IF;
        END IF;
    ELSE
        v_skipped := v_skipped || jsonb_build_object('source', 'video_milestone', 'reason', 'no_videos');
    END IF;

    RETURN jsonb_build_object(
        'ambassador_id', p_ambassador,
        'month',         p_month,
        'level',         coalesce(v_review.level, 'none'),
        'issued',        v_issued,
        'skipped',       v_skipped,
        'issued_count',  jsonb_array_length(v_issued));
END
$function$;

COMMENT ON FUNCTION public.hg_issue_monthly_package(uuid, text, uuid) IS
  'Grants the fixed-rule rewards for one graded month: the standard package and the video milestone. Automatic, idempotent, and recorded against the admin who ran the grading. Recognition stays a separate, named decision.';


-- ---------------------------------------------------------------------------
-- 3. Grade a whole month, then pay every ambassador in it.
--
--    This is the single entry point the console calls. It deliberately does the
--    scoring first and the paying second: an ambassador is paid on the grade the
--    month actually holds, including a manual override made before the run.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_apply_monthly_scores(
    p_month text,
    p_actor uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
    r        record;
    v_scored integer := 0;
    v_issued integer := 0;
    v_rows   jsonb := '[]'::jsonb;
    v_one    jsonb;
BEGIN
    IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

    FOR r IN
        SELECT x.ambassador_id
          FROM public.ambassador_monthly_reviews x
          JOIN public.ambassadors a ON a.profile_id = x.ambassador_id AND a.status = 'active'
         WHERE x.month = p_month
         ORDER BY x.ambassador_id
    LOOP
        BEGIN
            PERFORM public.hg_ambassador_apply_score(r.ambassador_id, p_month);
            v_scored := v_scored + 1;

            v_one := public.hg_issue_monthly_package(r.ambassador_id, p_month, p_actor);
            v_issued := v_issued + coalesce((v_one->>'issued_count')::integer, 0);
            v_rows := v_rows || v_one;
        EXCEPTION WHEN OTHERS THEN
            -- One ambassador's failure must not stop the month. The row is
            -- reported with the reason so the screen can show who was missed
            -- rather than silently paying everybody else.
            v_rows := v_rows || jsonb_build_object(
                'ambassador_id', r.ambassador_id, 'month', p_month,
                'error', SQLERRM);
        END;
    END LOOP;

    RETURN jsonb_build_object(
        'month', p_month, 'scored', v_scored, 'issued', v_issued, 'ambassadors', v_rows);
END
$function$;

COMMENT ON FUNCTION public.hg_apply_monthly_scores(text, uuid) IS
  'Grades every active ambassador for a month and then grants their fixed-rule rewards automatically. Per-ambassador failures are reported, never allowed to stop the run.';


-- ---------------------------------------------------------------------------
-- 4. Permissions. Service role only: this moves money.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.hg_auto_grant_key(uuid, text, text, text),
                       public.hg_issue_monthly_package(uuid, text, uuid),
                       public.hg_apply_monthly_scores(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_auto_grant_key(uuid, text, text, text),
                       public.hg_issue_monthly_package(uuid, text, uuid),
                       public.hg_apply_monthly_scores(text, uuid)
  TO service_role;


-- ---------------------------------------------------------------------------
-- 5. Prove it, on this database, at migration time.
--
--    Everything runs inside a block that deletes what it wrote. It proves the
--    property that matters and is otherwise invisible until an ambassador
--    complains: running the same month twice pays once.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
    v_amb   uuid;
    v_actor uuid;
    v_first jsonb;
    v_again jsonb;
    v_rows  integer;
BEGIN
    SELECT a.profile_id INTO v_amb
      FROM public.ambassadors a
      JOIN public.profiles p ON p.id = a.profile_id AND p.role::text IN ('admin','super_admin')
     LIMIT 1;
    IF v_amb IS NULL THEN
        RAISE NOTICE 'no admin-ambassador fixture - automatic issuance check skipped';
        RETURN;
    END IF;
    v_actor := v_amb;
    -- The package path authorises through auth.uid(), which is NULL unless a
    -- request claim is set. The backend always arrives as service_role, so the
    -- check emulates that; without it this block exercises a different code
    -- path from the one production uses.
    PERFORM set_config('request.jwt.claims',
                       json_build_object('role', 'service_role', 'sub', v_actor)::text, true);

    -- A graded review for a month far in the future, so it cannot collide with
    -- real data even if this block were to fail halfway.
    INSERT INTO public.ambassador_monthly_reviews
        (ambassador_id, month, signups_count, orders_count, assigned_count,
         seen_count, shared_count, completion_rate, score, level, level_source)
    VALUES (v_amb, '2099-02', 99, 99, 1, 1, 1, 100, 100, 'exceptional', 'automatic')
    ON CONFLICT (ambassador_id, month) DO NOTHING;

    v_first := public.hg_issue_monthly_package(v_amb, '2099-02', v_actor);
    v_again := public.hg_issue_monthly_package(v_amb, '2099-02', v_actor);

    IF (v_first->>'issued_count')::integer = 0 THEN
        RAISE EXCEPTION 'the package issued nothing for an exceptional month - automatic issuance is not working';
    END IF;
    IF (v_again->>'issued_count')::integer <> 0 THEN
        RAISE EXCEPTION 'a second run issued % more rewards - the idempotency guard failed', v_again->>'issued_count';
    END IF;

    SELECT count(*) INTO v_rows FROM public.ambassador_grants
     WHERE ambassador_id = v_amb AND month = '2099-02';
    IF v_rows <> (v_first->>'issued_count')::integer THEN
        RAISE EXCEPTION 'expected % grant rows, found %', v_first->>'issued_count', v_rows;
    END IF;

    -- Abort the sub-block: it rolls back EVERYTHING written in it. The previous
    -- version deleted the grant and review rows only, so the HP, free sides,
    -- vouchers and ledger entries the package had just issued stayed on a real
    -- ambassador's account. A migration that pays somebody to prove itself is
    -- not a check.
    RAISE EXCEPTION 'issuance_verified:%', v_first->>'issued_count';
EXCEPTION
    WHEN raise_exception THEN
        IF SQLERRM LIKE 'issuance_verified:%' THEN
            RAISE NOTICE 'automatic issuance verified: % grants on the first run, 0 on the second (rolled back)',
                split_part(SQLERRM, ':', 2);
        ELSE
            RAISE;
        END IF;
    WHEN OTHERS THEN
        RAISE;
END $verify$;

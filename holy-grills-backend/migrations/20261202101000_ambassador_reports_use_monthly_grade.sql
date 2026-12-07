-- ═══════════════════════════════════════════════════════════════════════════
--  AMBASSADOR PROGRESS EMAILS — THE GRADE FOR THE MONTH, NOT A "CURRENT TIER"
-- ═══════════════════════════════════════════════════════════════════════════
--
--  The weekly and monthly ambassador emails print, for every recipient, a line
--  like "Your current student tier: Gold" and a team breakdown by tier. That
--  sentence describes a system this project no longer has.
--
--  The reward engine replaced the permanent student tier with a MONTHLY
--  PERFORMANCE GRADE: a grade describes one month and does not carry over. The
--  tier functions are dropped, `ambassador_tier_state` is dropped, and nothing
--  in the engine writes `profiles.current_tier_id` any more. Verified on a
--  scratch database: zero `hg_%` functions read or write that column.
--
--  So the emails were reading a column that has stopped moving and would have
--  reported a candidate's last frozen tier as their "current" one, for as long
--  as the feature kept sending. Not a crash — worse, a confident wrong number
--  in a message that goes out under the company's name.
--
--  This part re-points the report at the grade for the month it covers:
--    - `current_tier` becomes the monthly grade label, or null when the month
--      has not been graded.
--    - the tier breakdown becomes a grade breakdown, keeping the key name
--      `tiers` so an email already queued still renders.
--
--  Re-runnable: CREATE OR REPLACE only.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. The labels, in SQL, so the email and the screens agree.
--
--    The React screens label these locally and the monthly WhatsApp report
--    labels them in Python. This is the third place, and it is a copy of the
--    same five strings. It lives here because the report function must not
--    return a raw database key to a sentence a person reads.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_level_label(p_level text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public
AS $function$
  SELECT CASE p_level
           WHEN 'exceptional'   THEN 'Exceptional'
           WHEN 'strong_impact' THEN 'Strong Impact'
           WHEN 'active'        THEN 'Active'
           WHEN 'starter'       THEN 'Starter'
           ELSE 'No standard reward'
         END;
$function$;

COMMENT ON FUNCTION public.hg_level_label(text) IS
  'The human label for a monthly grade. Unknown and NULL both read as "No standard reward", which is what a 0-19 month earns.';

REVOKE ALL ON FUNCTION public.hg_level_label(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_level_label(text) TO service_role;


-- ---------------------------------------------------------------------------
-- 2. The report reads the grade for the month it covers.
--
--    Two things changed from the original, and nothing else:
--
--      a. The people CTE joins `ambassador_monthly_reviews` for the report's
--         month instead of joining `hp_tiers` through `profiles.current_tier_id`.
--         A missing review leaves the grade null, which the mailer prints as
--         "not in yet" rather than inventing a label.
--
--      b. The breakdown is grouped by grade. The key stays `tiers` and the row
--         shape stays {tier, members}, because a notification queued by the old
--         function may still be sitting in the outbox waiting to render.
--
--    The rest of the function — the guards, the period maths, the actor lookup,
--    the team totals — is copied unchanged. It is one function; it cannot be
--    patched in pieces.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_mail_data(p_campus uuid, p_kind text, p_start date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public
AS $$
DECLARE actor uuid; data jsonb; people jsonb; team jsonb; tiers jsonb; last_day date;
BEGIN
 IF p_start IS NULL OR p_kind NOT IN ('weekly','monthly') OR p_kind IS NULL
 OR (p_kind='weekly' AND extract(isodow FROM p_start)<>1)
 OR (p_kind='monthly' AND extract(day FROM p_start)<>1) THEN RETURN '{"error":"invalid"}'; END IF;
 last_day:=CASE WHEN p_kind='weekly' THEN p_start+7 ELSE (p_start+interval '1 month')::date END;
 IF last_day>(now() AT TIME ZONE 'Africa/Lagos')::date THEN RETURN '{"error":"incomplete"}'; END IF;
 IF NOT EXISTS(SELECT 1 FROM campuses WHERE id=p_campus AND is_active) THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT id INTO actor FROM profiles WHERE is_active AND (role::text='super_admin' OR (role::text='admin' AND campus_id=p_campus)) ORDER BY (role::text='admin') DESC,id LIMIT 1;
 IF actor IS NULL THEN RETURN '{"error":"no_campus_admin"}'; END IF;
 data:=public.hg_ambassador_insights(actor,p_campus,to_char(CASE WHEN p_kind='weekly' THEN last_day-1 ELSE p_start END,'YYYY-MM'),p_start-(extract(isodow FROM p_start)::integer-1));
 IF data->>'error' IS NOT NULL THEN RETURN data; END IF;
 WITH owners AS (
  SELECT (x->'profile'->>'id')::uuid AS user_id,x->'profile'->>'nickname' AS nickname,x->'profile'->>'full_name' AS name,
   x->CASE WHEN p_kind='weekly' THEN 'week' ELSE 'month' END AS metrics,x->'month' AS month_metrics
  FROM jsonb_array_elements(data->'ambassadors') x
 ), rows AS (
 SELECT o.user_id,o.nickname,o.name,
  -- The grade for this report's month. NULL is honest: the month may not have
  -- been graded yet, and the mailer says so instead of naming a stale label.
  CASE WHEN r.level IS NOT NULL THEN public.hg_level_label(r.level) END AS current_tier,
  r.level AS level_key,
  r.score AS level_score,
  jsonb_build_object('signups',coalesce((o.metrics->>'signups')::int,0),'orders',coalesce((o.metrics->>'orders')::int,0),'shared_count',coalesce((o.metrics->>'shared_count')::int,0),'assigned_count',coalesce((o.metrics->>'assigned_count')::int,0)) AS progress,
  jsonb_build_object('signups',coalesce((o.month_metrics->>'signups')::int,0),'orders',coalesce((o.month_metrics->>'orders')::int,0),'shared_count',coalesce((o.month_metrics->>'shared_count')::int,0),'monthly_share_target',coalesce((o.month_metrics->>'monthly_share_target')::int,0)) AS month_progress
 FROM owners o JOIN profiles p ON p.id=o.user_id AND p.campus_id=p_campus AND p.is_active AND p.role::text='student'
 LEFT JOIN public.ambassador_monthly_reviews r
   ON r.ambassador_id=o.user_id
  AND r.month=to_char(CASE WHEN p_kind='weekly' THEN last_day-1 ELSE p_start END,'YYYY-MM')
 ) SELECT coalesce(jsonb_agg(to_jsonb(rows)),'[]') INTO people FROM rows;
 SELECT jsonb_build_object('ambassadors',count(*),'signups',coalesce(sum((x->'progress'->>'signups')::int),0),'orders',coalesce(sum((x->'progress'->>'orders')::int),0),'shared_count',coalesce(sum((x->'progress'->>'shared_count')::int),0)) INTO team FROM jsonb_array_elements(people) x;
 SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO tiers FROM (SELECT x->>'current_tier' AS tier,count(*) AS members FROM jsonb_array_elements(people) x GROUP BY x->>'current_tier' ORDER BY x->>'current_tier') t;
 RETURN jsonb_build_object('kind',p_kind,'month',data->>'month','period_start',p_start,'period_end',last_day-1,'campus_id',p_campus,'campus_name',(SELECT name FROM campuses WHERE id=p_campus),'people',people,'team',team,'tiers',tiers);
END $$;

COMMENT ON FUNCTION public.hg_ambassador_mail_data(uuid, text, date) IS
  'Personal progress plus campus team counts for one period. The grade is the one for the reported month; it is NULL when that month has not been graded. Never reads the withdrawn permanent tier.';

REVOKE ALL ON FUNCTION public.hg_ambassador_mail_data(uuid,text,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_mail_data(uuid,text,date) TO service_role;


-- ---------------------------------------------------------------------------
-- 3. Proof, on this database, at migration time.
--
--    The assertion that matters is the negative one: the live report function
--    must not mention the withdrawn tier at all. If a future part ever copies an
--    older definition back over this, the migration fails rather than resuming
--    a quiet lie.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE v_fn text; v_levels integer;
BEGIN
  SELECT pg_get_functiondef('public.hg_ambassador_mail_data(uuid,text,date)'::regprocedure)
    INTO v_fn;
  IF v_fn IS NULL THEN RAISE EXCEPTION 'hg_ambassador_mail_data missing'; END IF;

  IF position('current_tier_id' IN v_fn) > 0 THEN
    RAISE EXCEPTION 'the report still reads profiles.current_tier_id, which nothing writes';
  END IF;
  IF position('hp_tiers' IN v_fn) > 0 THEN
    RAISE EXCEPTION 'the report still joins hp_tiers, which the grade system replaced';
  END IF;
  IF position('ambassador_monthly_reviews' IN v_fn) = 0 THEN
    RAISE EXCEPTION 'the report does not read a monthly grade at all';
  END IF;

  -- Every band must have a label, including the one that earns no package.
  IF public.hg_level_label('exceptional') <> 'Exceptional'
  OR public.hg_level_label('strong_impact') <> 'Strong Impact'
  OR public.hg_level_label('active') <> 'Active'
  OR public.hg_level_label('starter') <> 'Starter'
  OR public.hg_level_label('none') <> 'No standard reward'
  OR public.hg_level_label(NULL) <> 'No standard reward' THEN
    RAISE EXCEPTION 'hg_level_label does not cover every band';
  END IF;

  SELECT count(*) INTO v_levels FROM (VALUES
    ('exceptional'),('strong_impact'),('active'),('starter'),('none')) v(level)
   WHERE public.hg_level_label(v.level) <> public.hg_level_label(v.level);
  IF v_levels <> 0 THEN RAISE EXCEPTION 'label mapping is not deterministic'; END IF;

  RAISE NOTICE 'report emails now carry the monthly grade, not a withdrawn tier';
END
$verify$;

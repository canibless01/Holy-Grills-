-- Deploy the existing repository report function to the drifted live schema.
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

NOTIFY pgrst,'reload schema';

-- Read existing birthday, streak and email records; no new tracking or awards.
CREATE FUNCTION public.hg_community_activity(p_actor uuid,p_scope uuid DEFAULT NULL,p_month date DEFAULT NULL,
 p_birth_offset integer DEFAULT 0,p_streak_offset integer DEFAULT 0,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public,hg_internal AS $$
DECLARE actor public.profiles%rowtype;scope uuid;today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
 monday date;month_start date;result jsonb;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND OR actor.role::text NOT IN ('admin','super_admin') THEN RETURN '{"error":"forbidden"}';END IF;
 IF actor.role::text<>'super_admin' AND (actor.campus_id IS NULL OR (p_scope IS NOT NULL AND p_scope<>actor.campus_id)) THEN RETURN '{"error":"forbidden"}';END IF;
 scope:=CASE WHEN actor.role::text='super_admin' THEN p_scope ELSE actor.campus_id END;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_birth_offset IS NULL OR p_birth_offset<0 OR p_streak_offset IS NULL OR p_streak_offset<0
 THEN RETURN '{"error":"range"}';END IF;
 monday:=date_trunc('week',today)::date;month_start:=date_trunc('month',coalesce(p_month,today))::date;
 WITH people AS MATERIALIZED(SELECT p.id,coalesce(nullif(btrim(p.nickname),''),p.full_name,'Member') name,p.phone,p.faculty,p.department,p.date_of_birth,p.role::text role,p.campus_id
  FROM public.profiles p WHERE p.is_active AND (scope IS NULL OR p.campus_id=scope)),
 birthdays AS MATERIALIZED(SELECT id,name,phone,faculty,department,role,campus_id,extract(day FROM date_of_birth)::int birthday_day,to_char(date_of_birth,'DD Mon') birthday
  FROM people WHERE date_of_birth IS NOT NULL AND extract(month FROM date_of_birth)=extract(month FROM month_start)),
 streaks AS MATERIALIZED(SELECT p.id,p.name,p.campus_id,s.last_login_date,s.cycle_week_number,s.consecutive_weeks,
  (SELECT count(*) FROM jsonb_each_text(coalesce(s.week_state,'{}'::jsonb)) WHERE key ~ '^[0-6]$' AND value IN ('checked','reclaimed')) checked_days,
  coalesce(s.week_state->>((today-monday)::text) IN ('checked','reclaimed'),false) checked_today
  FROM people p JOIN public.login_streaks s ON s.user_id=p.id WHERE p.role='student' AND s.current_week_start=monday),
 active_streaks AS MATERIALIZED(SELECT * FROM streaks WHERE checked_days>0)
 SELECT jsonb_build_object('as_of',now(),'month',to_char(month_start,'YYYY-MM'),'week_start',monday,
  'birthday_total',(SELECT count(*) FROM birthdays),
  'birthdays',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT * FROM birthdays ORDER BY birthday_day,name,id OFFSET p_birth_offset LIMIT p_limit) x),
  'streak_total',(SELECT count(*) FROM active_streaks),
  'checked_today',(SELECT count(*) FROM active_streaks WHERE checked_today),
  'streaks',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT * FROM active_streaks ORDER BY checked_days DESC,name,id OFFSET p_streak_offset LIMIT p_limit) x),
  'birthday_reports',(SELECT coalesce(jsonb_agg(jsonb_build_object('campus_id',e.campus_id,'state',e.state,'provider',e.receipt->>'provider','updated_at',e.updated_at,'people_at_send',e.payload->'count')),'[]'::jsonb)
   FROM hg_internal.operations_emails e WHERE e.kind='birthday_report' AND e.reference=to_char(month_start,'YYYY-MM') AND (scope IS NULL OR e.campus_id=scope)),
  'birth_offset',p_birth_offset,'streak_offset',p_streak_offset,'limit',p_limit) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.hg_community_activity(uuid,uuid,date,integer,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_community_activity(uuid,uuid,date,integer,integer,integer) TO service_role;

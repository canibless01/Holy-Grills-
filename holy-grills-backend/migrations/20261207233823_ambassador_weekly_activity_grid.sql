-- Durable batches for the existing manual promotional-post activity records.
CREATE TABLE hg_internal.ambassador_activity_batches (
 request_id uuid PRIMARY KEY, actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 campus_id uuid REFERENCES public.campuses(id) ON DELETE CASCADE, week_start date NOT NULL,
 changes jsonb NOT NULL, result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hg_internal.ambassador_activity_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hg_internal.ambassador_activity_batches FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON hg_internal.ambassador_activity_batches TO service_role;
CREATE INDEX ambassador_activity_week ON public.ambassador_promo_assignments(created_at,ambassador_id);

CREATE OR REPLACE FUNCTION public.hg_ambassador_activity_grid(p_actor uuid,p_scope uuid,p_week date,p_action text DEFAULT 'read',p_request uuid DEFAULT NULL,p_changes jsonb DEFAULT '[]')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE actor public.profiles%ROWTYPE; scope uuid:=p_scope; first_at timestamptz; last_at timestamptz;
 entry jsonb; target public.ambassador_promo_assignments%ROWTYPE; receipt hg_internal.ambassador_activity_batches%ROWTYPE;
 answer jsonb; changed integer:=0;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=p_actor AND is_active;
 IF NOT FOUND OR actor.role::text NOT IN ('super_admin','admin','community_manager') THEN RETURN '{"error":"forbidden"}'; END IF;
 IF actor.role::text<>'super_admin' THEN
  IF actor.campus_id IS NULL OR (scope IS NOT NULL AND scope<>actor.campus_id) THEN RETURN '{"error":"forbidden"}'; END IF;
  scope:=actor.campus_id;
 END IF;
 IF p_week IS NULL OR extract(isodow FROM p_week)<>1 OR p_action IS NULL OR p_action NOT IN ('read','save') THEN RETURN '{"error":"invalid"}'; END IF;
 first_at:=p_week::timestamp AT TIME ZONE 'Africa/Lagos'; last_at:=(p_week+7)::timestamp AT TIME ZONE 'Africa/Lagos';
 IF p_action='read' THEN
  WITH owners AS MATERIALIZED (
   SELECT a.profile_id,a.campus_id,a.whatsapp_phone,p.full_name,p.nickname,p.phone
   FROM public.ambassadors a JOIN public.profiles p ON p.id=a.profile_id
   WHERE a.status='active' AND p.is_active AND p.role::text<>'super_admin' AND a.campus_id IS NOT DISTINCT FROM p.campus_id
    AND (scope IS NULL OR a.campus_id=scope)
  ), entries AS (
   SELECT a.ambassador_id,jsonb_agg(jsonb_build_object('id',a.id,'message_id',a.message_id,
    'day',(a.created_at AT TIME ZONE 'Africa/Lagos')::date,'status',a.status,'updated_at',a.updated_at,
    'caption',left(m.caption,120)) ORDER BY a.created_at,a.id) AS posts
   FROM public.ambassador_promo_assignments a JOIN owners o ON o.profile_id=a.ambassador_id
    JOIN public.ambassador_promo_messages m ON m.id=a.message_id AND m.deleted_at IS NULL
   WHERE a.created_at>=first_at AND a.created_at<last_at GROUP BY a.ambassador_id
  ) SELECT jsonb_build_object('week_start',p_week,'week_end',p_week+6,'as_of',now(),
   'people',coalesce(jsonb_agg(to_jsonb(o)||jsonb_build_object('posts',coalesce(e.posts,'[]')) ORDER BY o.full_name,o.profile_id),'[]'))
   INTO answer FROM owners o LEFT JOIN entries e ON e.ambassador_id=o.profile_id;
  RETURN answer;
 END IF;
 IF p_request IS NULL OR jsonb_typeof(p_changes) IS DISTINCT FROM 'array' OR jsonb_array_length(p_changes) NOT BETWEEN 1 AND 1000 THEN RETURN '{"error":"invalid"}'; END IF;
 IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(p_changes) x)<>jsonb_array_length(p_changes) THEN RETURN '{"error":"invalid"}'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('amb-grid:'||p_request::text,0));
 SELECT * INTO receipt FROM hg_internal.ambassador_activity_batches WHERE request_id=p_request;
 IF FOUND THEN
  IF receipt.actor_id IS DISTINCT FROM p_actor OR receipt.campus_id IS DISTINCT FROM scope OR receipt.week_start<>p_week OR receipt.changes IS DISTINCT FROM p_changes THEN RETURN '{"error":"conflict"}'; END IF;
  RETURN receipt.result||'{"replayed":true}';
 END IF;
 -- Validate and lock the ENTIRE batch before updating any row. Deterministic
 -- locks avoid cross-manager deadlocks; timestamps catch stale/ABA edits.
 FOR entry IN SELECT value FROM jsonb_array_elements(p_changes) ORDER BY value->>'id' LOOP
  IF entry->>'status' IS NULL OR entry->>'status' NOT IN ('pending','seen','shared') OR entry->>'expected_status' IS NULL OR entry->>'expected_updated_at' IS NULL THEN RETURN '{"error":"invalid"}'; END IF;
  SELECT a.* INTO target FROM public.ambassador_promo_assignments a
   JOIN public.ambassadors amb ON amb.profile_id=a.ambassador_id AND amb.status='active'
   JOIN public.profiles p ON p.id=amb.profile_id AND p.is_active AND p.campus_id IS NOT DISTINCT FROM amb.campus_id AND p.role::text<>'super_admin'
   JOIN public.ambassador_promo_messages m ON m.id=a.message_id AND m.deleted_at IS NULL
   WHERE a.id=(entry->>'id')::uuid AND (scope IS NULL OR amb.campus_id=scope)
    AND a.created_at>=first_at AND a.created_at<last_at
   FOR UPDATE OF a FOR SHARE OF amb,p,m;
  IF NOT FOUND OR target.status IS DISTINCT FROM entry->>'expected_status' OR target.updated_at IS DISTINCT FROM (entry->>'expected_updated_at')::timestamptz THEN RETURN '{"error":"stale"}'; END IF;
  IF (target.created_at AT TIME ZONE 'Africa/Lagos')::date>(now() AT TIME ZONE 'Africa/Lagos')::date THEN RETURN '{"error":"future"}'; END IF;
 END LOOP;
 FOR entry IN SELECT value FROM jsonb_array_elements(p_changes) ORDER BY value->>'id' LOOP
  UPDATE public.ambassador_promo_assignments SET status=entry->>'status',updated_by=p_actor WHERE id=(entry->>'id')::uuid;
  changed:=changed+1;
 END LOOP;
 answer:=jsonb_build_object('saved',changed,'request_id',p_request,'replayed',false);
 INSERT INTO hg_internal.ambassador_activity_batches(request_id,actor_id,campus_id,week_start,changes,result) VALUES(p_request,p_actor,scope,p_week,p_changes,answer);
 INSERT INTO public.admin_audit_logs(actor_id,actor_role,entity_type,entity_id,action,after_value,campus_id)
 VALUES(p_actor,actor.role::text,'ambassador_programme',p_request::text,'ambassador_activity_batch',jsonb_build_object('week',p_week,'changes',p_changes),scope);
 RETURN answer;
EXCEPTION WHEN invalid_text_representation OR datetime_field_overflow OR invalid_datetime_format THEN RETURN '{"error":"invalid"}';
END $$;
REVOKE ALL ON FUNCTION public.hg_ambassador_activity_grid(uuid,uuid,date,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_activity_grid(uuid,uuid,date,text,uuid,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';

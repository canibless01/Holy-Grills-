-- Community managers receive only their own campus's abandoned-cart alerts.
-- Existing operational recipient settings and all other message kinds are unchanged.
CREATE OR REPLACE FUNCTION public.hg_operations_email_recipients(p_campus uuid, p_kind text)
RETURNS TABLE(email text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  SELECT DISTINCT lower(btrim(candidate.email))
  FROM (
    SELECT jsonb_array_elements_text(coalesce(s.value->'recipients','[]'::jsonb)) AS email
    FROM public.system_settings s
    WHERE s.key='campus_operations_email' AND s.campus_id=p_campus AND NOT s.is_public
    UNION ALL
    SELECT p.email FROM public.profiles p
    WHERE p_kind='abandoned_cart' AND p.role='community_manager'
      AND p.is_active IS TRUE AND p.campus_id=p_campus
  ) candidate
  WHERE nullif(btrim(candidate.email),'') IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.hg_operations_email_recipients(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_operations_email_recipients(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.hg_queue_operations_email(p_campus uuid, p_kind text, p_reference text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE cfg jsonb;recipient text;flag text;
BEGIN
 flag:=CASE p_kind WHEN 'paid_order' THEN 'paid_order_alerts' WHEN 'abandoned_cart' THEN 'abandoned_cart_alerts' ELSE p_kind END;
 SELECT value INTO cfg FROM public.system_settings WHERE key='campus_operations_email' AND campus_id=p_campus AND NOT is_public;
 IF cfg IS NULL OR NOT coalesce((cfg->>flag)::boolean,p_kind='birthday_report') THEN RETURN; END IF;
 FOR recipient IN SELECT email FROM public.hg_operations_email_recipients(p_campus,p_kind) LOOP
  INSERT INTO hg_internal.operations_emails(campus_id,kind,reference,recipient,payload)
   VALUES(p_campus,p_kind,p_reference,recipient,p_payload) ON CONFLICT DO NOTHING;
 END LOOP;
END $function$
;

CREATE OR REPLACE FUNCTION public.hg_operations_email_outbox(p_action text, p_id uuid DEFAULT NULL::uuid, p_token uuid DEFAULT NULL::uuid, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE due_at timestamptz;result jsonb;row hg_internal.operations_emails%rowtype;cfg jsonb;flag text;
BEGIN
 IF p_action='claim' THEN
  UPDATE hg_internal.operations_emails SET state='uncertain',updated_at=now() WHERE state='sending' AND lease_until<now();
  UPDATE hg_internal.operations_emails SET state='pending',token=NULL,updated_at=now() WHERE state='claimed' AND lease_until<now();
  WITH due AS (SELECT id FROM hg_internal.operations_emails WHERE state='pending' AND available_at<=now() AND (p_data->>'campus_id' IS NULL OR campus_id=(p_data->>'campus_id')::uuid) AND (p_data->>'catering_request_id' IS NULL OR (kind='catering_status' AND payload->>'request_id'=p_data->>'catering_request_id')) ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED),
  claimed AS (UPDATE hg_internal.operations_emails e SET state='claimed',token=gen_random_uuid(),lease_until=now()+interval '10 minutes',updated_at=now() FROM due WHERE e.id=due.id RETURNING e.*)
  SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]') INTO result FROM claimed c;RETURN result;
 ELSIF p_action IN ('begin','finish') THEN
  SELECT * INTO row FROM hg_internal.operations_emails WHERE id=p_id AND token=p_token FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_action='finish' THEN
   IF row.state<>'sending' OR p_data->>'state' NOT IN ('accepted','failed','uncertain','cancelled') THEN RETURN NULL; END IF;
   UPDATE hg_internal.operations_emails SET state=p_data->>'state',receipt=p_data->'receipt',updated_at=now() WHERE id=row.id;
   RETURN '{"saved":true}';
  END IF;
  IF row.state<>'claimed' OR row.lease_until<now() THEN RETURN NULL; END IF;
  IF row.kind='catering_status' THEN
   IF NOT EXISTS(SELECT 1 FROM public.catering_requests r JOIN public.campuses c ON c.id=r.campus_id AND c.is_active
     WHERE r.id=(row.payload->>'request_id')::uuid AND r.campus_id=row.campus_id AND lower(btrim(r.email))=row.recipient
       AND r.status=row.payload->>'status'
       AND NOT EXISTS(SELECT 1 FROM hg_internal.operations_emails newer WHERE newer.kind='catering_status' AND newer.payload->>'request_id'=row.payload->>'request_id' AND (newer.payload->>'version')::timestamptz>(row.payload->>'version')::timestamptz)) THEN
    UPDATE hg_internal.operations_emails SET state='cancelled',updated_at=now() WHERE id=row.id;RETURN NULL;
   END IF;
  ELSE
  flag:=CASE row.kind WHEN 'paid_order' THEN 'paid_order_alerts' WHEN 'abandoned_cart' THEN 'abandoned_cart_alerts' ELSE row.kind END;
  SELECT value INTO cfg FROM public.system_settings WHERE key='campus_operations_email' AND campus_id=row.campus_id AND NOT is_public;
  IF cfg IS NULL OR NOT coalesce((cfg->>flag)::boolean,row.kind='birthday_report') OR NOT EXISTS(SELECT 1 FROM public.hg_operations_email_recipients(row.campus_id,row.kind) r WHERE r.email=row.recipient)
   OR NOT EXISTS(SELECT 1 FROM public.campuses WHERE id=row.campus_id AND is_active) THEN
   UPDATE hg_internal.operations_emails SET state='cancelled',updated_at=now() WHERE id=row.id;RETURN NULL;
  END IF;
  END IF;
  IF row.kind='abandoned_cart' THEN
   due_at:=public.hg_operations_cart_alert_due((row.payload->>'cart_id')::uuid);
   IF due_at IS NULL THEN
    UPDATE hg_internal.operations_emails SET state='cancelled',updated_at=now() WHERE id=row.id;RETURN NULL;
   ELSIF due_at>now() THEN
    UPDATE hg_internal.operations_emails SET state='pending',available_at=due_at,token=NULL,lease_until=NULL,updated_at=now() WHERE id=row.id;RETURN NULL;
   END IF;
  END IF;
  UPDATE hg_internal.operations_emails SET state='sending',updated_at=now() WHERE id=row.id;
  RETURN to_jsonb(row);
 END IF;
 RAISE EXCEPTION 'Invalid operations email action';
END $function$
;


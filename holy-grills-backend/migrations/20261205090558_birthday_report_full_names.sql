-- Only future birthday-report payloads change. Existing receipts remain intact.
DO $$ DECLARE source text; BEGIN
 source:=pg_get_functiondef('public.hg_queue_birthday_reports(uuid)'::regprocedure);
 IF md5(source)<>'85df83d2268ad6af75520921dc1bb6ca'
 OR strpos(source,$old$coalesce(nullif(btrim(p.nickname), ''), p.full_name)$old$)=0
 THEN RAISE EXCEPTION 'Birthday report source changed; inspect before applying'; END IF;
 EXECUTE replace(source,$old$coalesce(nullif(btrim(p.nickname), ''), p.full_name)$old$,$new$p.full_name$new$);
END $$;

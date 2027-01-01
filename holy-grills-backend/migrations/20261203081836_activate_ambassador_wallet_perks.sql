-- Owner-approved 3 December split: preserve total meal + wallet face value.
-- No issued grant, wallet balance or campus-specific override is changed.
DO $$ DECLARE package record;next_meal numeric;next_wallet numeric;BEGIN
 FOR package IN SELECT * FROM public.ambassador_level_packages WHERE campus_id IS NULL AND level IN ('strong_impact','exceptional') FOR UPDATE LOOP
  next_meal:=CASE package.level WHEN 'strong_impact' THEN 1000 ELSE 1250 END;
  next_wallet:=CASE package.level WHEN 'strong_impact' THEN 500 ELSE 750 END;
  IF package.meal_discount=next_meal AND package.wallet_credit=next_wallet THEN CONTINUE;END IF;
  IF package.wallet_credit<>0 OR package.meal_discount<>(CASE package.level WHEN 'strong_impact' THEN 1500 ELSE 2000 END)
   THEN RAISE EXCEPTION 'Package changed before approved wallet budget activation: %',package.level;END IF;
  UPDATE public.ambassador_level_packages SET meal_discount=next_meal,wallet_credit=next_wallet,updated_at=now() WHERE id=package.id;
  INSERT INTO public.admin_audit_logs(actor_role,action,entity_type,entity_id,after_value,before_value)
  VALUES('system','owner_approved_wallet_budget','ambassador_level_packages',package.id::text,
   jsonb_build_object('meal_discount',next_meal,'wallet_credit',next_wallet,'authorization','Owner approved in conversation, 3 December 2026'),to_jsonb(package));
 END LOOP;
END $$;

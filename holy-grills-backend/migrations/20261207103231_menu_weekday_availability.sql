-- Add optional weekdays without changing any existing menu configuration/price/order.
ALTER TABLE public.menu_item_availability ADD COLUMN IF NOT EXISTS available_weekdays smallint[];
ALTER TABLE public.menu_item_availability ADD CONSTRAINT menu_availability_weekdays_valid
 CHECK (available_weekdays IS NULL OR (cardinality(available_weekdays) BETWEEN 1 AND 7
  AND array_position(available_weekdays,NULL) IS NULL
  AND available_weekdays <@ ARRAY[1,2,3,4,5,6,7]::smallint[]));

-- Atomic backstop for stale quotes and direct service-role admissions, including
-- zero-priced menu-linked reward lines. A rejection rolls back the order/payment.
CREATE OR REPLACE FUNCTION hg_internal.enforce_menu_order_weekday()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE owner_order public.orders%ROWTYPE; days smallint[]; target_day date;
BEGIN
 IF NEW.menu_item_id IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO owner_order FROM public.orders WHERE id=NEW.order_id;
 SELECT available_weekdays INTO days FROM public.menu_item_availability
  WHERE menu_item_id=NEW.menu_item_id AND campus_id=owner_order.campus_id FOR SHARE;
 IF days IS NULL THEN RETURN NEW; END IF;
 target_day:=(CASE WHEN owner_order.is_scheduled THEN owner_order.scheduled_for ELSE owner_order.created_at END AT TIME ZONE 'Africa/Lagos')::date;
 IF target_day IS NULL OR NOT extract(isodow FROM target_day)::integer=ANY(days) THEN
  RAISE EXCEPTION 'menu_item_weekday_unavailable' USING ERRCODE='P0001';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hg_internal.enforce_menu_order_weekday() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER enforce_menu_order_weekday BEFORE INSERT OR UPDATE OF menu_item_id,order_id ON public.order_items
 FOR EACH ROW EXECUTE FUNCTION hg_internal.enforce_menu_order_weekday();
NOTIFY pgrst,'reload schema';

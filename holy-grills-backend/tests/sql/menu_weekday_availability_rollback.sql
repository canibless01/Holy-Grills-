BEGIN;
DO $$
DECLARE c uuid:=gen_random_uuid(); meal uuid:=gen_random_uuid(); category uuid:=gen_random_uuid(); saturday uuid:=gen_random_uuid(); monday uuid:=gen_random_uuid(); target uuid; refused boolean; old_count bigint;
BEGIN
 INSERT INTO campuses(id,name,slug) VALUES(c,'Weekday audit','weekday-audit-'||c);
 INSERT INTO menu_categories(id,name,slug,campus_id) VALUES(category,'Weekday audit','weekday-'||category,c);
 INSERT INTO menu_items(id,category_id,campus_id,name,slug,price,is_available) VALUES(meal,category,c,'Weekday audit meal','weekday-'||meal,100,true);
 INSERT INTO menu_item_availability(menu_item_id,campus_id,is_available,available_weekdays) VALUES(meal,c,true,ARRAY[6]::smallint[]);
 INSERT INTO orders(id,campus_id,subtotal,delivery_fee,total_amount,status,payment_status,is_scheduled,scheduled_for)
 VALUES(saturday,c,100,0,100,'received','pending',true,'2026-12-12 08:00+01'),(monday,c,100,0,100,'received','pending',true,'2026-12-14 08:00+01');
 INSERT INTO order_items(order_id,menu_item_id,name_snapshot,price_snapshot,quantity,line_total) VALUES(saturday,meal,'Allowed',100,1,100);
 refused:=false;
 BEGIN
  INSERT INTO order_items(order_id,menu_item_id,name_snapshot,price_snapshot,quantity,line_total) VALUES(monday,meal,'Blocked',100,1,100);
 EXCEPTION WHEN SQLSTATE 'P0001' THEN refused:=SQLERRM='menu_item_weekday_unavailable'; END;
 IF NOT refused THEN RAISE EXCEPTION 'weekday bypass'; END IF;
 -- Menu-linked free rewards cannot bypass the same rule.
 refused:=false;
 BEGIN
  INSERT INTO order_items(order_id,menu_item_id,name_snapshot,price_snapshot,quantity,line_total) VALUES(monday,meal,'Free reward',0,1,0);
 EXCEPTION WHEN SQLSTATE 'P0001' THEN refused:=SQLERRM='menu_item_weekday_unavailable'; END;
 IF NOT refused THEN RAISE EXCEPTION 'reward weekday bypass'; END IF;
 -- A stale quote admitted in a subtransaction leaves no parent or line behind.
 SELECT count(*) INTO old_count FROM orders;
 BEGIN
  target:=gen_random_uuid();
  INSERT INTO orders(id,campus_id,subtotal,delivery_fee,total_amount,status,payment_status,is_scheduled,scheduled_for)
   VALUES(target,c,100,0,100,'received','pending',true,'2026-12-14 08:00+01');
  INSERT INTO order_items(order_id,menu_item_id,name_snapshot,price_snapshot,quantity,line_total) VALUES(target,meal,'Stale',100,1,100);
 EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL; END;
 IF EXISTS(SELECT 1 FROM orders WHERE id=target) OR (SELECT count(*) FROM orders)<>old_count THEN RAISE EXCEPTION 'failed admission leaked order'; END IF;
 -- Clearing the optional rule restores ordinary behaviour; no historic rows rewritten.
 UPDATE menu_item_availability SET available_weekdays=NULL WHERE menu_item_id=meal AND campus_id=c;
 INSERT INTO order_items(order_id,menu_item_id,name_snapshot,price_snapshot,quantity,line_total) VALUES(monday,meal,'Everyday',100,1,100);
 refused:=false;
 BEGIN UPDATE menu_item_availability SET available_weekdays=ARRAY[0,8]::smallint[] WHERE menu_item_id=meal; EXCEPTION WHEN check_violation THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'invalid days accepted';END IF;
END $$;
ROLLBACK;

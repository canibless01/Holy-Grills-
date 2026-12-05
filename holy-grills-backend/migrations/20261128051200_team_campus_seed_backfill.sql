-- Follow-up to 20261127203322_team_workspace.sql.
--
-- The original migration seeded team_settings, the responsibility templates and
-- the default reminder rules for the campuses that existed at the time. A campus
-- created afterwards would have no settings row, so GET /api/team answered 400
-- for everyone on that campus.
--
-- Review fixes (see the review of the first draft of this file):
--  1. The seed is now strictly one-shot. If the campus already has a
--     team_settings row it returns immediately and changes NOTHING — an
--     administrator's deleted template, deleted reminder or switched-off
--     reviewer_by_default can never come back.
--  2. Seeding no longer waits for a daily tick. The backend calls it when the
--     admin creates a campus and repairs a missing row on the read path.
--  3. Template units fixed: WhatsApp Manager "Response rate (within 2hrs)" is a
--     percent metric targeting 95 (it was hours/0.95) and "Community engagement"
--     is a percent metric targeting 5 (it was count/0.05).
--  4. hg_team_due_candidates() is NOT redefined here. It keeps the definition
--     from 20261127203322 and only stops depending on a repair that no longer
--     happens inside it.
--
-- Additive only: safe to run once, safe to re-run. Existing rows are untouched.

CREATE OR REPLACE FUNCTION public.hg_team_seed_campus(p_campus uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE tpl jsonb := $templates$[{"name": "Operations Lead", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "5673331e-adb3-4361-a5d5-c7b13b4a90e4", "title": "Order fulfillment on-time rate", "direction": "higher", "unit": "percent", "target": 95.0, "tolerance": 1, "evidence_required": true}, {"id": "788bdd27-11d9-4d95-96e3-db68b808d47a", "title": "Incident resolution time (hrs)", "direction": "lower", "unit": "hours", "target": 48.0, "tolerance": 1, "evidence_required": true}, {"id": "a44f8a2f-434b-443d-937a-848600fa3132", "title": "Team weekly submission compliance", "direction": "higher", "unit": "percent", "target": 100.0, "tolerance": 1, "evidence_required": true}, {"id": "05fe430b-01b4-41d8-9ba5-6908e826a933", "title": "Customer complaint resolution time (hrs)", "direction": "lower", "unit": "hours", "target": 48.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Kitchen / Fulfilment", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "c4e81ac1-41af-4aee-9342-f30b3022ccd5", "title": "Prep readiness on time", "direction": "higher", "unit": "percent", "target": 100.0, "tolerance": 1, "evidence_required": true}, {"id": "2a5481d1-b230-457f-9d07-191fb536dd81", "title": "Order accuracy", "direction": "higher", "unit": "percent", "target": 98.0, "tolerance": 1, "evidence_required": true}, {"id": "2d9d0b8d-fa95-4020-85e0-47f1104e7ef8", "title": "Quality pass rate", "direction": "higher", "unit": "percent", "target": 95.0, "tolerance": 1, "evidence_required": true}, {"id": "de8424da-b21e-4374-825e-876327d4a007", "title": "Waste/spoilage rate", "direction": "lower", "unit": "percent", "target": 5.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Designer", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "0b18956a-9393-46e4-be47-79a74fa4f682", "title": "Weekly design output (count, excl. templates)", "direction": "higher", "unit": "count", "target": 3.0, "tolerance": 1, "evidence_required": true}, {"id": "f84c1971-5230-47d8-b687-75a23b8e72ad", "title": "Turnaround compliance (%)", "direction": "higher", "unit": "percent", "target": 90.0, "tolerance": 1, "evidence_required": true}, {"id": "a323f8dd-17f0-4264-b28b-fd23181a7172", "title": "Revision rounds per design (avg)", "direction": "lower", "unit": "count", "target": 2.0, "tolerance": 1, "evidence_required": true}, {"id": "5e3bbbcc-8c03-486f-9e94-e1ab564e3221", "title": "Off-brand corrections needed (count)", "direction": "lower", "unit": "count", "target": 0.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Instagram / TikTok Manager", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "b9ced99c-5f27-4658-a673-8ccc173376fb", "title": "Comment/DM response rate", "direction": "higher", "unit": "percent", "target": 90.0, "tolerance": 1, "evidence_required": true}, {"id": "55de84d0-6605-4096-978d-1fa6af7cc300", "title": "Engagement/growth (month-over-month)", "direction": "higher", "unit": "percent", "target": 5.0, "tolerance": 1, "evidence_required": true}, {"id": "3b9da643-eed7-40ae-a30d-da2d7bc4f2c0", "title": "Ideas generated per week", "direction": "higher", "unit": "count", "target": 4.0, "tolerance": 1, "evidence_required": true}, {"id": "bc80bd56-dbfd-4db6-8f81-3cb2da02bc21", "title": "Content calendar adherence (weeks ahead)", "direction": "higher", "unit": "weeks", "target": 1.0, "tolerance": 1, "evidence_required": true}]}, {"name": "WhatsApp Manager", "description": "Editable operations-workbook template. Targets apply when a new week is opened.", "targets": [{"id": "c109b548-bd70-49aa-a6e8-bc80b67aa849", "title": "Response rate (within 2hrs)", "direction": "higher", "unit": "percent", "target": 95.0, "tolerance": 1, "evidence_required": true}, {"id": "6c58b390-1de2-4f3f-a868-5eabcfcac6eb", "title": "Daily Status posting", "direction": "higher", "unit": "percent", "target": 100.0, "tolerance": 1, "evidence_required": true}, {"id": "26cf0a03-d9dc-4e3e-aa3a-72a0014c7497", "title": "Community engagement (month-over-month)", "direction": "higher", "unit": "percent", "target": 5.0, "tolerance": 1, "evidence_required": true}, {"id": "5cc08327-86be-4514-b026-26713779c21d", "title": "Escalation speed (minutes)", "direction": "lower", "unit": "minutes", "target": 15.0, "tolerance": 1, "evidence_required": true}]}, {"name": "Brand Manager", "description": "Editable starting template for online brand/community coordination.", "targets": [{"id": "ab9729ec-25f0-460b-a32b-d5dab837993b", "title": "Next-week content ready for review", "target": 75, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "fc96a58b-01a6-4122-a588-754d372ed16e", "title": "Team submissions reviewed", "target": 100, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "bb1a11d1-584c-4a84-b279-74e73f7430dc", "title": "Unowned blockers", "target": 0, "unit": "count", "direction": "lower", "tolerance": 1, "evidence_required": true}]}, {"name": "Community Manager", "description": "Editable starting template for online brand/community coordination.", "targets": [{"id": "735c842c-c90a-419b-908b-5b23773e1648", "title": "Ambassador progress reviewed", "target": 100, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "f497c07a-1ea4-4db5-81c1-c55dbb7a97a1", "title": "Community replies within two hours", "target": 95, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}, {"id": "62d04fd0-182d-4f6e-9433-3d1432d86154", "title": "Next-week community content ready", "target": 75, "unit": "percent", "direction": "higher", "tolerance": 1, "evidence_required": true}]}]$templates$::jsonb;
BEGIN
 IF p_campus IS NULL OR NOT EXISTS(SELECT 1 FROM campuses WHERE id=p_campus AND is_active) THEN RETURN false; END IF;
 -- The whole point: an already-configured campus is NEVER touched. This single
 -- guard is what keeps deleted templates, deleted reminders and an admin's
 -- reviewer_by_default change permanent.
 IF EXISTS(SELECT 1 FROM team_settings WHERE campus_id=p_campus) THEN RETURN false; END IF;
 INSERT INTO team_settings(campus_id) VALUES(p_campus) ON CONFLICT(campus_id) DO NOTHING;
 INSERT INTO team_responsibilities(campus_id,name,description,targets,reviewer_by_default)
  SELECT p_campus,r->>'name',r->>'description',r->'targets',r->>'name' IN ('Brand Manager','Operations Lead')
  FROM jsonb_array_elements(tpl) r
  ON CONFLICT(campus_id,name) DO NOTHING;
 INSERT INTO team_reminder_rules(campus_id,title,weekdays,minute_of_day)
  SELECT p_campus,'This week: your next step',ARRAY[1],540
  WHERE NOT EXISTS(SELECT 1 FROM team_reminder_rules r WHERE r.campus_id=p_campus AND r.title='This week: your next step');
 INSERT INTO team_reminder_rules(campus_id,title,weekdays,minute_of_day)
  SELECT p_campus,'Your team update is due today',ARRAY[4],900
  WHERE NOT EXISTS(SELECT 1 FROM team_reminder_rules r WHERE r.campus_id=p_campus AND r.title='Your team update is due today');
 INSERT INTO team_reminder_rules(campus_id,responsibility_id,title,weekdays,minute_of_day,outstanding_only)
  SELECT p_campus,r.id,'Your community is waiting for today’s update',ARRAY[1,2,3,4,5,6],540,false
  FROM team_responsibilities r WHERE r.campus_id=p_campus AND r.name='WhatsApp Manager'
  AND NOT EXISTS(SELECT 1 FROM team_reminder_rules x WHERE x.campus_id=p_campus AND x.title='Your community is waiting for today’s update');
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.hg_team_seed_campus(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hg_team_seed_campus(uuid) TO service_role;

-- Backfill: campuses created between the first migration and this one, which are
-- missing a settings row, get seeded exactly once here. Campuses that already
-- have a settings row are skipped by hg_team_seed_campus itself.
DO $$
DECLARE c record;
BEGIN
 IF to_regclass('public.team_settings') IS NULL THEN RETURN; END IF;
 FOR c IN SELECT id FROM campuses WHERE is_active AND NOT EXISTS(SELECT 1 FROM team_settings s WHERE s.campus_id=campuses.id) LOOP
  PERFORM hg_team_seed_campus(c.id);
 END LOOP;
END $$;

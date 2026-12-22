-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 12 — EXCEPTIONAL ACTIVITIES
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Not every ambassador promotes the same way. Some share flyers, some make
--  videos, some do both. Flyer sharing is already measured - it is the
--  consistency component of the score, read straight from Promo Distribution.
--  This part covers the other two ways of contributing, and it deliberately
--  does NOT touch the score.
--
--  WHY SEPARATE FROM THE SCORE
--    The score answers "how well did the standard job go?" - sign-ups, orders,
--    participation. Making a video is not the standard job. Adding video points
--    to the score would let a good videographer with no sign-ups outrank someone
--    who did the job properly, which is both wrong and impossible to explain to
--    either of them. So exceptional activities stack ON TOP, as separate grants
--    with their own source, and the report shows them as their own line.
--
--  TWO KINDS, ONE SHAPE
--    1. Video milestones - a count, looked up in a table. 1 video = 250 HP,
--       2 = 500, 3 = 750, 4 = 1,000. Monthly only; nothing accumulates across
--       months. An admin enters the verified count and the reward is looked up.
--    2. Recognitions - Best Creative 1st/2nd/3rd, Outstanding Contribution.
--       An admin picks a person per month; the reward is looked up; the admin
--       may adjust it and the adjustment is recorded against their name.
--
--  WHAT DOES NOT EXIST HERE, ON PURPOSE
--    No video submission portal. No upload, no tag, no review queue, no status
--    machine. The brief says the count is entered and verified by an admin, and
--    that is exactly what happens: one number, one name, one date.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. Video milestones. A table of steps, not a formula, so the kitchen can add
--    a 5-video step without anybody editing SQL.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ambassador_video_milestones (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_id    uuid REFERENCES public.campuses(id),   -- NULL = every campus
  videos       integer NOT NULL CHECK (videos BETWEEN 1 AND 100),
  hp_amount    integer NOT NULL CHECK (hp_amount >= 0),
  is_active    boolean NOT NULL DEFAULT true,
  created_by   uuid REFERENCES public.profiles(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_video_ms_global
  ON public.ambassador_video_milestones (videos) WHERE campus_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_video_ms_campus
  ON public.ambassador_video_milestones (campus_id, videos) WHERE campus_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_amb_video_ms_updated ON public.ambassador_video_milestones;
CREATE TRIGGER trg_amb_video_ms_updated BEFORE UPDATE ON public.ambassador_video_milestones
  FOR EACH ROW EXECUTE FUNCTION public.hg_ambassador_set_updated_at();

ALTER TABLE public.ambassador_video_milestones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_video_milestones_service ON public.ambassador_video_milestones;
CREATE POLICY ambassador_video_milestones_service ON public.ambassador_video_milestones
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_video_milestones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_video_milestones TO service_role;

INSERT INTO public.ambassador_video_milestones (campus_id, videos, hp_amount) VALUES
  (NULL, 1, 250), (NULL, 2, 500), (NULL, 3, 750), (NULL, 4, 1000)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. What one ambassador made this month - and what that is worth.
--
--    The look-up is "the highest step at or below the count", so 5 videos
--    earns the 4-video reward rather than nothing. Uncapped above, and the
--    reward is not multiplied by the count: the steps ARE the reward.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ambassador_video_activity (
  ambassador_id  uuid NOT NULL REFERENCES public.ambassadors(profile_id) ON DELETE CASCADE,
  month          text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  videos         integer NOT NULL DEFAULT 0 CHECK (videos BETWEEN 0 AND 100),
  note           text,
  verified_by    uuid REFERENCES public.profiles(id),
  verified_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ambassador_id, month)
);

DROP TRIGGER IF EXISTS trg_amb_video_activity_updated ON public.ambassador_video_activity;
CREATE TRIGGER trg_amb_video_activity_updated BEFORE UPDATE ON public.ambassador_video_activity
  FOR EACH ROW EXECUTE FUNCTION public.hg_ambassador_set_updated_at();

ALTER TABLE public.ambassador_video_activity ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_video_activity_service ON public.ambassador_video_activity;
CREATE POLICY ambassador_video_activity_service ON public.ambassador_video_activity
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_video_activity FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_video_activity TO service_role;

CREATE OR REPLACE FUNCTION public.hg_ambassador_video_reward(p_ambassador uuid, p_month text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_campus uuid; v_videos integer; v_hp integer; v_step integer;
BEGIN
  SELECT campus_id INTO v_campus FROM public.ambassadors WHERE profile_id = p_ambassador;

  SELECT videos INTO v_videos FROM public.ambassador_video_activity
   WHERE ambassador_id = p_ambassador AND month = p_month;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('videos', 0, 'hp', 0, 'step', 0, 'recorded', false);
  END IF;

  SELECT m.videos, m.hp_amount INTO v_step, v_hp
    FROM public.ambassador_video_milestones m
   WHERE m.is_active AND m.videos <= v_videos
     AND (m.campus_id = v_campus OR m.campus_id IS NULL)
   ORDER BY m.videos DESC, (m.campus_id IS NOT NULL) DESC
   LIMIT 1;

  RETURN jsonb_build_object('videos', v_videos, 'hp', coalesce(v_hp, 0),
                            'step', coalesce(v_step, 0), 'recorded', true);
END
$function$;

COMMENT ON FUNCTION public.hg_ambassador_video_reward(uuid, text) IS
  'Videos verified this month and the HP that step is worth. Monthly only - nothing carries over.';

-- ---------------------------------------------------------------------------
-- 3. Recognitions: the awards that cannot be counted.
--    Each has a default value; an admin adjusting it records why.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ambassador_recognition_types (
  code         text PRIMARY KEY,
  label        text NOT NULL,
  default_hp   integer NOT NULL DEFAULT 0 CHECK (default_hp >= 0),
  -- One recipient per month per code, unless the code allows a tie.
  one_per_month boolean NOT NULL DEFAULT true,
  is_active    boolean NOT NULL DEFAULT true,
  sort_order   integer NOT NULL DEFAULT 100,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS trg_amb_recog_types_updated ON public.ambassador_recognition_types;
CREATE TRIGGER trg_amb_recog_types_updated BEFORE UPDATE ON public.ambassador_recognition_types
  FOR EACH ROW EXECUTE FUNCTION public.hg_ambassador_set_updated_at();
ALTER TABLE public.ambassador_recognition_types ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_recognition_types_service ON public.ambassador_recognition_types;
CREATE POLICY ambassador_recognition_types_service ON public.ambassador_recognition_types
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_recognition_types FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_recognition_types TO service_role;

INSERT INTO public.ambassador_recognition_types (code, label, default_hp, sort_order) VALUES
  ('best_creative_1', 'Best Creative — 1st',      2000, 10),
  ('best_creative_2', 'Best Creative — 2nd',      1000, 20),
  ('best_creative_3', 'Best Creative — 3rd',       500, 30),
  ('outstanding',     'Outstanding Contribution',  500, 40)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ambassador_recognition_awards (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recognition    text NOT NULL REFERENCES public.ambassador_recognition_types(code),
  ambassador_id  uuid NOT NULL REFERENCES public.ambassadors(profile_id) ON DELETE CASCADE,
  month          text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  default_hp     integer NOT NULL DEFAULT 0,
  hp_awarded     integer NOT NULL CHECK (hp_awarded >= 0),
  -- Set when a person changed the default. Required to differ from default_hp.
  adjustment_note text,
  note           text,
  awarded_by     uuid NOT NULL REFERENCES public.profiles(id),
  award_id       uuid,   -- the ambassador_grants row, once issued
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT amb_recognition_adjustment_explained
    CHECK (hp_awarded = default_hp OR nullif(btrim(coalesce(adjustment_note,'')),'') IS NOT NULL)
);
-- One winner per recognition per month - Best Creative 1st goes to one person.
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_recognition_month
  ON public.ambassador_recognition_awards (recognition, month) WHERE recognition IS NOT NULL;
-- One person cannot collect the same recognition twice in a month.
CREATE UNIQUE INDEX IF NOT EXISTS uq_amb_recognition_person
  ON public.ambassador_recognition_awards (recognition, ambassador_id, month);

DROP TRIGGER IF EXISTS trg_amb_recognition_awards_updated ON public.ambassador_recognition_awards;
CREATE TRIGGER trg_amb_recognition_awards_updated BEFORE UPDATE ON public.ambassador_recognition_awards
  FOR EACH ROW EXECUTE FUNCTION public.hg_ambassador_set_updated_at();

ALTER TABLE public.ambassador_recognition_awards ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ambassador_recognition_awards_service ON public.ambassador_recognition_awards;
CREATE POLICY ambassador_recognition_awards_service ON public.ambassador_recognition_awards
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.ambassador_recognition_awards FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ambassador_recognition_awards TO service_role;

COMMENT ON TABLE public.ambassador_recognition_awards IS
  'Best Creative and Outstanding Contribution, one recipient per award per month. Adjusting the default HP requires a reason, recorded against the admin.';

-- ---------------------------------------------------------------------------
-- 4. Record a month's videos. Idempotent: re-recording the same count updates
--    the row rather than creating a second one, so a correction is possible
--    and still leaves one row per month.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_set_video_activity(
    p_ambassador uuid, p_month text, p_videos integer,
    p_actor uuid, p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_actor public.profiles%ROWTYPE; v_reward jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;
  IF p_videos IS NULL OR p_videos < 0 OR p_videos > 100 THEN RAISE EXCEPTION 'invalid_video_count'; END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor AND is_active;
  IF NOT FOUND OR v_actor.role::text NOT IN ('admin','super_admin') THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF v_actor.role::text <> 'super_admin' THEN
    IF NOT EXISTS (SELECT 1 FROM public.ambassadors a WHERE a.profile_id = p_ambassador
                    AND a.campus_id IS NOT DISTINCT FROM v_actor.campus_id) THEN
      RAISE EXCEPTION 'forbidden';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ambassadors WHERE profile_id = p_ambassador AND status = 'active') THEN
    RAISE EXCEPTION 'not_an_ambassador';
  END IF;

  INSERT INTO public.ambassador_video_activity
    (ambassador_id, month, videos, note, verified_by, verified_at)
  VALUES (p_ambassador, p_month, p_videos, nullif(btrim(coalesce(p_note,'')),''), p_actor, now())
  ON CONFLICT (ambassador_id, month) DO UPDATE
    SET videos = EXCLUDED.videos, note = EXCLUDED.note,
        verified_by = EXCLUDED.verified_by, verified_at = EXCLUDED.verified_at;

  v_reward := public.hg_ambassador_video_reward(p_ambassador, p_month);
  RETURN v_reward || jsonb_build_object('ambassador_id', p_ambassador, 'month', p_month);
END
$function$;

-- ---------------------------------------------------------------------------
-- 5. Award a recognition. One recipient per month; re-awarding the same person
--    the same recognition replaces the row rather than stacking it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_award_recognition(
    p_recognition text, p_ambassador uuid, p_month text, p_actor uuid,
    p_hp integer DEFAULT NULL, p_adjustment_note text DEFAULT NULL, p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_type  public.ambassador_recognition_types%ROWTYPE;
  v_hp    integer;
  v_row   public.ambassador_recognition_awards%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'invalid_month'; END IF;

  SELECT * INTO v_type FROM public.ambassador_recognition_types WHERE code = p_recognition AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_recognition'; END IF;

  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor AND is_active;
  IF NOT FOUND OR v_actor.role::text NOT IN ('admin','super_admin') THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF v_actor.role::text <> 'super_admin' THEN
    IF NOT EXISTS (SELECT 1 FROM public.ambassadors a WHERE a.profile_id = p_ambassador
                    AND a.campus_id IS NOT DISTINCT FROM v_actor.campus_id) THEN
      RAISE EXCEPTION 'forbidden';
    END IF;
  END IF;

  v_hp := coalesce(p_hp, v_type.default_hp);
  IF v_hp < 0 THEN RAISE EXCEPTION 'invalid_amount'; END IF;
  -- The constraint enforces this too; checking here gives a named error rather
  -- than a constraint name, because the screen has to explain it to a person.
  IF v_hp <> v_type.default_hp AND nullif(btrim(coalesce(p_adjustment_note,'')),'') IS NULL THEN
    RAISE EXCEPTION 'adjustment_note_required';
  END IF;

  INSERT INTO public.ambassador_recognition_awards
    (recognition, ambassador_id, month, default_hp, hp_awarded, adjustment_note, note, awarded_by)
  VALUES (p_recognition, p_ambassador, p_month, v_type.default_hp, v_hp,
          nullif(btrim(coalesce(p_adjustment_note,'')),''), nullif(btrim(coalesce(p_note,'')),''), p_actor)
  ON CONFLICT (recognition, ambassador_id, month) DO UPDATE
    SET hp_awarded = EXCLUDED.hp_awarded, adjustment_note = EXCLUDED.adjustment_note,
        note = EXCLUDED.note, awarded_by = EXCLUDED.awarded_by
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('id', v_row.id, 'recognition', v_row.recognition,
    'label', v_type.label, 'ambassador_id', v_row.ambassador_id, 'month', v_row.month,
    'hp_awarded', v_row.hp_awarded, 'default_hp', v_row.default_hp,
    'adjusted', v_row.hp_awarded <> v_row.default_hp);
END
$function$;

-- ---------------------------------------------------------------------------
-- 6. Everything exceptional for one month, in one read. Used by the summary and
--    by the screen, so the two cannot disagree.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_ambassador_exceptional(p_ambassador uuid, p_month text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'video', public.hg_ambassador_video_reward(p_ambassador, p_month),
    'recognitions', coalesce((
       SELECT jsonb_agg(jsonb_build_object(
                'recognition', a.recognition, 'label', t.label,
                'hp_awarded', a.hp_awarded, 'default_hp', a.default_hp,
                'adjusted', a.hp_awarded <> a.default_hp,
                'adjustment_note', a.adjustment_note, 'award_id', a.award_id)
              ORDER BY t.sort_order)
         FROM public.ambassador_recognition_awards a
         JOIN public.ambassador_recognition_types t ON t.code = a.recognition
        WHERE a.ambassador_id = p_ambassador AND a.month = p_month), '[]'::jsonb),
    'recognition_hp', coalesce((
       SELECT sum(a.hp_awarded) FROM public.ambassador_recognition_awards a
        WHERE a.ambassador_id = p_ambassador AND a.month = p_month), 0)
  );
$function$;

-- ---------------------------------------------------------------------------
-- 7. Permissions.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.hg_ambassador_video_reward(uuid, text),
                       public.hg_set_video_activity(uuid, text, integer, uuid, text),
                       public.hg_award_recognition(text, uuid, text, uuid, integer, text, text),
                       public.hg_ambassador_exceptional(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_ambassador_video_reward(uuid, text),
                          public.hg_set_video_activity(uuid, text, integer, uuid, text),
                          public.hg_award_recognition(text, uuid, text, uuid, integer, text, text),
                          public.hg_ambassador_exceptional(uuid, text)
  TO service_role;

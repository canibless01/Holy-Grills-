-- Holy Grills Reward & Performance Engine — Section 1
--
-- Two changes, both small and both about meal discounts being usable by people
-- who are not ambassadors.
--
--   1. Meal-discount vouchers now default to 60 days, not 14. Fourteen days is
--      short for a monthly reward: an ambassador who is busy, travelling or
--      simply eating elsewhere loses the reward without ever using it, and an
--      unredeemed voucher is not a saving — it is a promise we quietly broke.
--      Sixty days gives a monthly reward a fair chance of actually being used.
--
--   2. A meal discount can now be issued to any active member, tagged with who
--      it was for (ambassador, team member, customer). Until now the issuing
--      function required an active ambassador, so the November team package
--      ("500 HP + N1,000 meal discount") could not be delivered at all: team
--      members are not ambassadors. This is an extension of the existing
--      voucher system, NOT a second one — same table, same voucher codes, same
--      redemption path, same expiry job.
--
-- Nothing here drops or rewrites existing data. Every statement is re-runnable.
--
-- Design notes that must not be lost:
--   * `amount` on a meal_discount grant is the MAX MEAL VALUE of the voucher,
--     i.e. the liability we cap ourselves at. The actual cost is the discount
--     really taken, which is only known at redemption. Do not report the
--     granted total as expenditure.
--   * The existing programme setting `ambassador_meal_discount_default_validity`
--     keeps its name because a live deployment already has a row under it and
--     renaming the key would orphan that value. Its meaning widens rather than
--     changes. New installs are seeded at 60; an existing install has its 14
--     raised to 60 once, and only if it is still exactly the old default.

-- ---------------------------------------------------------------------------
-- 1. Column defaults
-- ---------------------------------------------------------------------------
-- ambassador_grants carries validity_days; ambassador_meal_discounts does NOT
-- (it stores expires_at only). The second ALTER is therefore guarded on the
-- column existing, not just the table, so this cannot fail on a live database
-- that is shaped like the one the schema migration created.
DO $migration$
BEGIN
    IF to_regclass('public.ambassador_grants') IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public.ambassador_grants ALTER COLUMN validity_days SET DEFAULT 60';
    END IF;
    IF to_regclass('public.ambassador_meal_discounts') IS NOT NULL
       AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'ambassador_meal_discounts'
             AND column_name = 'validity_days') THEN
        EXECUTE 'ALTER TABLE public.ambassador_meal_discounts ALTER COLUMN validity_days SET DEFAULT 60';
    END IF;
END
$migration$;

-- ---------------------------------------------------------------------------
-- 2. Who the discount is for
--    Nullable on purpose: every voucher already in the table predates this and
--    was an ambassador's, but backfilling is unnecessary and a failed backfill
--    during a migration is worse than a null we interpret as 'ambassador'.
-- ---------------------------------------------------------------------------
DO $migration$
BEGIN
    IF to_regclass('public.ambassador_meal_discounts') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'ambassador_meal_discounts'
             AND column_name = 'recipient_kind') THEN
        EXECUTE $ddl$
            ALTER TABLE public.ambassador_meal_discounts
                ADD COLUMN recipient_kind text
                    CHECK (recipient_kind IS NULL OR recipient_kind IN ('ambassador','team_member','customer'))
        $ddl$;
    END IF;
END
$migration$;

COMMENT ON COLUMN public.ambassador_meal_discounts.recipient_kind IS
    'Who the voucher is for. NULL means an ambassador voucher issued before this column existed.';

-- ---------------------------------------------------------------------------
-- 3. Programme setting: 60 days
--    Existing row: raise only the untouched 14 to 60, so an admin who
--    deliberately chose another value keeps it. Missing row: insert 60.
-- ---------------------------------------------------------------------------
UPDATE public.system_settings
   SET value = to_jsonb(60), updated_at = now()
 WHERE key = 'ambassador_meal_discount_default_validity'
   AND campus_id IS NULL
   AND (value #>> '{}') = '14';

INSERT INTO public.system_settings (key, value, campus_id, is_public, updated_at)
SELECT 'ambassador_meal_discount_default_validity', to_jsonb(60), NULL, false, now()
 WHERE NOT EXISTS (
    SELECT 1 FROM public.system_settings
     WHERE key = 'ambassador_meal_discount_default_validity' AND campus_id IS NULL);

-- ---------------------------------------------------------------------------
-- 4. Issuing an ambassador's voucher
--    The body is identical to the 20261107 recovery version; only the guard on
--    who may receive it is relaxed, and the recipient is recorded. Rewritten in
--    place so there is still exactly one function of this name.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_grant_ambassador_meal_discount(
  p_actor_id uuid,
  p_ambassador_id uuid,
  p_max_meal_value numeric,
  p_uses integer,
  p_validity_days integer,
  p_grant_id uuid DEFAULT NULL,
  p_source_note text DEFAULT NULL
)
RETURNS public.ambassador_meal_discounts
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_ambassador public.ambassadors;
  v_discount public.ambassador_meal_discounts;
  v_code text;
  v_kind text := 'ambassador';
BEGIN
  SELECT * INTO v_ambassador FROM public.ambassadors
  WHERE profile_id = p_ambassador_id AND status = 'active';

  IF NOT FOUND THEN
    -- A team-member voucher is the one case where the recipient is a real,
    -- active member who simply is not an ambassador. Everything else keeps the
    -- original refusal, so a caller cannot issue to a stranger by guessing an id.
    IF p_source_note = 'team_member' THEN
      PERFORM 1 FROM public.profiles WHERE id = p_ambassador_id AND is_active;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'ambassador_not_found' USING ERRCODE = 'P0002';
      END IF;
      -- Do not take the caller's word for it. A team member is a real thing in
      -- this database - an active team_memberships row - so check for one.
      -- Refusing rather than allowing when the table is absent is deliberate:
      -- with no team tables there are no team members, so nothing legitimate
      -- is being turned away.
      IF to_regclass('public.team_memberships') IS NULL THEN
        RAISE EXCEPTION 'team_workspace_not_installed';
      END IF;
      PERFORM 1 FROM public.team_memberships
       WHERE profile_id = p_ambassador_id AND active;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'ambassador_discount_requires_team_member';
      END IF;
      v_kind := 'team_member';
    ELSE
      RAISE EXCEPTION 'ambassador_not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  IF p_max_meal_value <= 0 OR p_uses < 1 OR p_validity_days < 1 THEN
    RAISE EXCEPTION 'invalid_discount_parameters' USING ERRCODE = '23514';
  END IF;

  v_code := 'HG-' || upper(substring(replace(gen_random_uuid()::text, '-', '') FROM 1 FOR 8));

  INSERT INTO public.ambassador_meal_discounts
    (ambassador_id, grant_id, code, max_meal_value, uses_total,
     uses_remaining, status, source_note, expires_at, created_by, recipient_kind)
  VALUES
    (p_ambassador_id, p_grant_id, v_code, p_max_meal_value, p_uses,
     p_uses, 'active', LEFT(COALESCE(p_source_note, ''), 500),
     now() + make_interval(days => p_validity_days), p_actor_id, v_kind)
  RETURNING * INTO v_discount;

  IF p_grant_id IS NOT NULL THEN
    UPDATE public.ambassador_grants
    SET meal_discount_id = v_discount.id,
        expires_at = v_discount.expires_at,
        validity_days = p_validity_days
    WHERE id = p_grant_id;
  END IF;

  RETURN v_discount;
END; $$;

-- The issuing functions are service-role only. Restated here because CREATE OR
-- REPLACE keeps the existing ACL — this documents it next to the definition.
REVOKE ALL ON FUNCTION public.hg_grant_ambassador_meal_discount(
    uuid, uuid, numeric, integer, integer, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_grant_ambassador_meal_discount(
    uuid, uuid, numeric, integer, integer, uuid, text) TO service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 8 — THE VOUCHERS ALREADY ISSUED
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Part 1 changed the DEFAULT validity from 14 days to 60. A default is not
--  retroactive: every voucher issued before that migration still expires 14
--  days after it was created, and the November cycle's vouchers therefore run
--  out on 15 December 2026 — a date nobody chose, arrived at by accident.
--
--  This part fixes what already exists, once, deliberately:
--
--    * only vouchers still ACTIVE and not yet expired are extended. A voucher
--      that already lapsed is not quietly resurrected, because somebody may
--      already have been told it was gone.
--    * the new expiry is `created_at + the setting`, never "now + 60": a
--      voucher issued seven weeks ago gets its full 60 days, not a fresh 60
--      days from today.
--    * a voucher already at or beyond that date is left alone, so re-running
--      this can never keep pushing an expiry forward.
--    * every extension is written down in hg_internal.voucher_extensions, so
--      "why is this one dated later than the rule says" has an answer.
--
--  It is a one-off statement guarded by that log. Run it, check the count, and
--  it will not act again on the same row.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE SCHEMA IF NOT EXISTS hg_internal;

CREATE TABLE IF NOT EXISTS hg_internal.voucher_extensions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discount_id  uuid NOT NULL REFERENCES public.ambassador_meal_discounts(id) ON DELETE CASCADE,
  old_expires  timestamptz,
  new_expires  timestamptz NOT NULL,
  days         integer NOT NULL,
  reason       text NOT NULL DEFAULT '60-day default applied retroactively',
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (discount_id)
);
REVOKE ALL ON hg_internal.voucher_extensions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON hg_internal.voucher_extensions TO service_role;

-- ---------------------------------------------------------------------------
-- The extension itself. Callable, so an admin can extend deliberately rather
-- than by re-running a migration.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_extend_active_vouchers(
    p_days integer DEFAULT 60,
    p_dry_run boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE
  r record; n integer := 0; skipped integer := 0;
  v_days integer := greatest(coalesce(p_days, 60), 1);
  v_would jsonb := '[]';
BEGIN
  FOR r IN
    SELECT d.id, d.code, d.ambassador_id, d.expires_at, d.created_at,
           d.created_at + make_interval(days => v_days) AS target
      FROM public.ambassador_meal_discounts d
     WHERE d.status = 'active'
       AND d.expires_at > now()
       -- Never extended before, so this is a one-off per voucher.
       AND NOT EXISTS (SELECT 1 FROM hg_internal.voucher_extensions e WHERE e.discount_id = d.id)
       -- Only where the rule really does give more time than it currently has.
       AND d.created_at + make_interval(days => v_days) > d.expires_at
     ORDER BY d.created_at
  LOOP
    n := n + 1;
    IF p_dry_run THEN
      v_would := v_would || jsonb_build_object('code', r.code, 'from', r.expires_at, 'to', r.target);
      CONTINUE;
    END IF;
    INSERT INTO hg_internal.voucher_extensions(discount_id, old_expires, new_expires, days)
    VALUES (r.id, r.expires_at, r.target, v_days)
    ON CONFLICT (discount_id) DO NOTHING;
    UPDATE public.ambassador_meal_discounts
       SET expires_at = r.target, updated_at = now()
     WHERE id = r.id;
  END LOOP;

  -- Count what was deliberately NOT touched, so "0 extended" is never mistaken
  -- for "nothing needed doing".
  SELECT count(*) INTO skipped
    FROM public.ambassador_meal_discounts d
   WHERE d.status = 'active' AND d.expires_at > now()
     AND (EXISTS (SELECT 1 FROM hg_internal.voucher_extensions e WHERE e.discount_id = d.id)
          OR d.created_at + make_interval(days => v_days) <= d.expires_at);

  RETURN jsonb_build_object('dry_run', coalesce(p_dry_run, false), 'extended', n,
                            'left_alone', skipped, 'days', v_days, 'preview', v_would);
END
$function$;

REVOKE ALL ON FUNCTION public.hg_extend_active_vouchers(integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_extend_active_vouchers(integer, boolean) TO service_role;

-- ── Dry run first. Read the preview, then run the real call. ───────────────
--   SELECT public.hg_extend_active_vouchers(60, true);
--   SELECT public.hg_extend_active_vouchers(60, false);

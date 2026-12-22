-- Ensure the grade-label dependency is present on older live schemas.
CREATE OR REPLACE FUNCTION public.hg_level_label(p_level text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public
AS $function$
  SELECT CASE p_level
           WHEN 'exceptional'   THEN 'Exceptional'
           WHEN 'strong_impact' THEN 'Strong Impact'
           WHEN 'active'        THEN 'Active'
           WHEN 'starter'       THEN 'Starter'
           ELSE 'No standard reward'
         END;
$function$;

COMMENT ON FUNCTION public.hg_level_label(text) IS
  'The human label for a monthly grade. Unknown and NULL both read as "No standard reward", which is what a 0-19 month earns.';

REVOKE ALL ON FUNCTION public.hg_level_label(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_level_label(text) TO service_role;


-- ---------------------------------------------------------------------------

NOTIFY pgrst,'reload schema';

-- TikTok in the global social links
-- ============================================================================
-- The admin screen (System Settings -> Social links) has supported TikTok since
-- the platform list was written, and the API validates it against
-- {tiktok.com, www.tiktok.com} over https only. What was missing was the value:
-- the saved global_social_links object had no `tiktok` key, so the footer never
-- rendered the icon no matter what the admin screen offered.
--
-- This fills the key in without touching any other platform, and does nothing
-- at all when a TikTok link is already saved, so it is safe to re-run. Editing
-- the field in the admin screen afterwards still wins: this is a seed, not a
-- constraint.
--
-- The URL is the handle in src/config/app.config.ts, which is the same one the
-- footer falls back to before settings load.

-- Existing row: add the key only when it is absent.
update public.system_settings
set value = coalesce(value, '{}'::jsonb)
            || jsonb_build_object('tiktok', 'https://www.tiktok.com/@grillthevibe'),
    updated_at = now()
where key = 'global_social_links'
  and campus_id is null
  and not (coalesce(value, '{}'::jsonb) ? 'tiktok');

-- No row at all: create it, public, so a signed-out visitor can read it from
-- GET /storefront/config/public (that route filters on is_public).
insert into public.system_settings (key, value, is_public, campus_id)
select 'global_social_links',
       -- Only the accounts the owner has given us. A guessed handle is worse
       -- than an empty icon.
       jsonb_build_object('tiktok', 'https://www.tiktok.com/@grillthevibe'),
       true,
       null
where not exists (
  select 1 from public.system_settings
  where key = 'global_social_links' and campus_id is null
);

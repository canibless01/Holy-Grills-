-- ════════════════════════════════════════════════════════════════════════════
-- MARKETPLACE — MORE THAN ONE SELLER
--
-- The marketplace already had vendors in it: a listing carries vendor_name, and
-- anybody can submit a vendor request that an admin approves. What it could not
-- do was put an approved vendor's item on sale, or show that vendor their own
-- orders. This adds the two links that were missing.
--
-- Re-runnable: every change is IF NOT EXISTS / CREATE OR REPLACE, and nothing
-- here drops a table or deletes a row.
-- ════════════════════════════════════════════════════════════════════════════

-- Which request a listing came from.
--
-- Without it, approving a request and creating a listing were two unrelated
-- facts, and a repeated approval had no way to know it had already published
-- this vendor's item.
ALTER TABLE public.marketplace_listings
  ADD COLUMN IF NOT EXISTS vendor_request_id uuid;

-- One published listing per request, enforced by the database rather than by a
-- check-then-insert in the API, so two admins clicking approve at once cannot
-- both publish.
CREATE UNIQUE INDEX IF NOT EXISTS marketplace_listings_vendor_request
  ON public.marketplace_listings(vendor_request_id)
  WHERE vendor_request_id IS NOT NULL;

COMMENT ON COLUMN public.marketplace_listings.vendor_request_id IS
  'The approved vendor request this listing was published from. Unique, so an approval publishes once.';

-- A vendor sees only their own shelf and their own orders.
--
-- The email on the request is the identity the admin approved, and it is copied
-- onto the listing as vendor_contact_email. Matching on lower-cased email means
-- a vendor signing in with the same address sees exactly their own rows, and
-- somebody else's email — even one typed into the sign-up form — does not.
CREATE OR REPLACE FUNCTION public.hg_marketplace_vendor_orders(p_actor uuid, p_kind text DEFAULT 'orders')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE me profiles%ROWTYPE; mail text;
BEGIN
 IF p_actor IS NULL THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT * INTO me FROM profiles WHERE id = p_actor AND is_active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 -- profiles may or may not carry an email column depending on the deployment,
 -- so this reads it without assuming it, and a vendor with no email simply has
 -- no shelf rather than an error.
 BEGIN
  SELECT lower(btrim(coalesce(email,''))) INTO mail FROM profiles WHERE id = p_actor;
 EXCEPTION WHEN undefined_column THEN mail := '';
 END;

 IF coalesce(mail,'') = '' THEN
  RETURN jsonb_build_object('listings','[]'::jsonb,'orders','[]'::jsonb,'vendor_email','');
 END IF;

 IF p_kind = 'listings' THEN
  RETURN jsonb_build_object('vendor_email', mail, 'orders', '[]'::jsonb, 'listings', coalesce((
   SELECT jsonb_agg(to_jsonb(l) ORDER BY l.created_at DESC)
   FROM marketplace_listings l
   WHERE lower(btrim(coalesce(l.vendor_contact_email,''))) = mail), '[]'::jsonb));
 END IF;

 -- Orders: what was bought from this vendor, newest first, with enough of the
 -- buyer to fulfil it and nothing more. No phone numbers, no addresses.
 RETURN jsonb_build_object('vendor_email', mail, 'listings', '[]'::jsonb, 'orders', coalesce((
  SELECT jsonb_agg(jsonb_build_object(
    'purchase_id', p.id, 'status', p.status, 'created_at', p.created_at,
    'is_fulfilled', p.is_fulfilled, 'quantity', p.quantity,
    'listing_id', l.id, 'title', l.title, 'price', l.price,
    'buyer', coalesce(nullif(b.nickname,''), split_part(coalesce(b.full_name,''), ' ', 1), 'Customer'))
   ORDER BY p.created_at DESC)
  FROM marketplace_purchases p
  JOIN marketplace_listings l ON l.id = p.listing_id
  LEFT JOIN profiles b ON b.id = p.user_id
  WHERE lower(btrim(coalesce(l.vendor_contact_email,''))) = mail), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION public.hg_marketplace_vendor_orders(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_marketplace_vendor_orders(uuid, text) TO service_role;

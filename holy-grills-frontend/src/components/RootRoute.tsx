import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { isHydratingPrerender } from '@/lib/hydrationMode';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import PublicHome from '@/pages/PublicHome';

const META = metaForPath('/');

/**
 * RootRoute — the one public homepage, at the root URL.
 *
 * `/` is the guest homepage, full stop. This is what the build pre-renders, so
 * a crawler reads the public introduction and the discovery blocks, and it is
 * what a visitor without a session sees. There is no second version of the
 * homepage competing for the route.
 *
 * A signed-in customer never sees it: after the public markup has hydrated they
 * are sent to `/dashboard`, which is their landing screen and has been since
 * the signed-in restructure. The redirect runs in an effect rather than during
 * render so the pre-rendered markup hydrates exactly as written, then the
 * router moves on.
 *
 * Referral links that point at the root keep working: `/?ref=CODE` forwards to
 * registration, the same behaviour the old root entry had. `/r/CODE` is
 * unchanged.
 */
export default function RootRoute() {
  const { isAuthenticated } = useHolyGrill();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const ref = params.get('ref') || params.get('referral');

  useEffect(() => {
    if (!ref || isAuthenticated) return;
    const query = new URLSearchParams({ ...Object.fromEntries(params), ref }).toString();
    navigate(`/register?${query}`, { replace: true });
  }, [ref, isAuthenticated, location.search]);

  // A signed-in customer belongs on their dashboard, not on the guest page.
  useEffect(() => {
    if (isAuthenticated && !isHydratingPrerender()) navigate('/dashboard', { replace: true });
  }, [isAuthenticated, navigate]);

  // While a referral redirect is in flight, render nothing on the client; the
  // pre-render still writes the homepage so the static markup is never empty.
  if (ref && !isAuthenticated && !isHydratingPrerender()) return null;

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} />
      <PublicHome />
    </>
  );
}

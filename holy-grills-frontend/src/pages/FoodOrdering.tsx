import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Flame, Info } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PublicActions, PublicPage, PublicSection } from '@/components/public/PublicPage';
import MealCard from '@/components/public/MealCard';
import { useCampus } from '@/lib/campusContext';
import { liveApi } from '@/lib/liveApi';
import APP_CONFIG from '@/config/app.config';

const META = metaForPath('/food');
const TRAIL = trailFor(META.path);

const ORDER_STEPS = [
  'Explore the available menu.',
  'Select your preferred meal.',
  'Choose available add-ons or options.',
  'Add items to your cart.',
  'Review your order.',
  'Provide the required delivery information.',
  'Complete checkout using an available payment method.',
  'Track your order through the supported tracking process.',
];

/**
 * Food & Ordering — the public food page.
 *
 * Everything commercial on this page is read from the backend for the visitor's
 * campus: categories, product names, descriptions, photos, prices and
 * availability. Nothing is typed into the source, and an unavailable item stays
 * visibly unavailable. If the read fails the page keeps its editorial content and
 * routes the visitor to the live menu instead of showing an empty shell.
 *
 * Guest ordering is stated plainly because it is real: `POST /api/orders`
 * accepts guest details, and the cart/receipt flow keeps working without an
 * account.
 */
export default function FoodOrdering() {
  const navigate = useNavigate();
  const { campusId, campuses } = useCampus();
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!campusId) { setItems([]); setCategories([]); return; }
    let live = true;
    setLoading(true);
    setFailed(false);
    Promise.all([
      liveApi.menu.getItems({ campus_id: campusId, available_only: 'false' }),
      liveApi.menu.getCategories({ campus_id: campusId }),
    ])
      .then(([menu, cats]: any[]) => {
        if (!live) return;
        setItems((menu?.items || []).slice(0, 6));
        setCategories(Array.isArray(cats) ? cats.filter((c) => c.is_active !== false) : []);
      })
      .catch(() => { if (live) { setFailed(true); setItems([]); setCategories([]); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [campusId]);

  const campusName = campuses?.find((c: any) => c.id === campusId)?.name || '';

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />
      <PublicPage
        eyebrow="Food & Ordering"
        title="Good food. Made for campus life."
        trail={TRAIL}
        intro="At Holy Grills, food is where many of our relationships begin. We create freshly prepared meals inspired by student preferences, everyday cravings and the joy of sharing good food."
      >
        <div className="max-w-3xl space-y-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
          <p>
            Our menu brings together open-flame grilled favourites, sides and creative meals designed to make
            everyday eating more enjoyable.
          </p>
          <ul className="flex flex-wrap gap-2 pt-1">
            {['Open-flame grilled favourites', 'Fries and wing plates', 'Loaded Spag', 'Sides and add-ons'].map((tag) => (
              <li key={tag} className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground">
                {tag}
              </li>
            ))}
          </ul>
        </div>

        <section aria-labelledby="menu-preview-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="max-w-2xl">
              <span className="hg-eyebrow">Our food</span>
              <h2 id="menu-preview-heading" className="font-heading font-extrabold text-lg sm:text-xl text-foreground mt-0.5">
                {campusName ? `What is on at ${campusName}` : 'The live menu'}
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">
                Names, prices, photos and availability below come straight from the live menu. The menu page
                always has the current list for your campus.
              </p>
            </div>
            <Link to="/menu" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-gradient-cta text-white text-sm font-bold shadow-glow">
              <Flame className="w-4 h-4" aria-hidden="true" />
              Open the menu
            </Link>
          </div>

          {categories.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2">
              {categories.map((category) => (
                <li key={category.id} className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground">
                  {category.name}
                </li>
              ))}
            </ul>
          )}

          {items.length > 0 ? (
            <div className="mt-4 grid grid-cols-2 lg:grid-cols-3 gap-3">
              {items.map((item) => (
                <MealCard key={item.id} item={item} onOpen={() => navigate(`/menu/${item.id}`)} />
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-card">
              {!campusId
                ? 'Choose your campus on the menu page and the live list will load for it.'
                : loading
                  ? 'Loading the current menu…'
                  : failed
                    ? 'The menu could not be read just now.'
                    : 'Nothing is listed at this moment.'}{' '}
              <Link to="/menu" className="font-bold text-primary">Open the live menu →</Link>
            </p>
          )}
        </section>

        <PublicSection eyebrow="Signature" title="Loaded Spag" id="loaded-spag">
          <p>{APP_CONFIG.brand.signatureDish.description}</p>
          <p>
            It combines spaghetti with ingredients including beef, hot dogs, plantain and vegetables to create a
            more substantial meal. Current price, options and availability are shown on the live menu.
          </p>
          <Link to="/menu" className="inline-flex items-center gap-1 text-sm font-bold text-primary">
            See it on the menu <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </PublicSection>

        <PublicSection eyebrow="How to order" title="From the menu to your plate" id="how-to-order">
          <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {ORDER_STEPS.map((step, index) => (
              <li key={step} className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-extrabold text-primary tabular-nums">
                  {index + 1}
                </span>
                <span className="text-sm text-foreground">{step}</span>
              </li>
            ))}
          </ol>
          <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-3.5 py-3 text-sm text-foreground">
            <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              You can order as a guest — no account needed to check out. An account is only required for order
              history, Holy Points and rewards.
            </span>
          </p>
        </PublicSection>

        <PublicSection eyebrow="Availability" title="Ordering windows and delivery" id="windows">
          <p>
            Opening windows, delivery areas and fees are set by the kitchen for each campus and are shown while
            you order — on the menu page, in the cart and at checkout. They can differ from day to day, so the
            platform (not this page) is the source of truth.
          </p>
          <p>
            Already ordered? Track it with the order number and tracking code from your confirmation email.
          </p>
        </PublicSection>

        <PublicActions
          primary={{ to: '/menu', label: 'Order Food' }}
          secondary={{ to: '/track-orders', label: 'Track an order' }}
        />
      </PublicPage>
    </>
  );
}

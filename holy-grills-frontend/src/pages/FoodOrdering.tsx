import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Flame, Info, ShoppingBag } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, CTAPanel, Chip, ImageTile, PageHero, PullQuote, SectionHead, StepRail } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';
import { useCampus } from '@/lib/campusContext';
import { liveApi } from '@/lib/liveApi';
import { formatNaira } from '@/lib/hgUtils';
import { menuImage } from '@/lib/menuImages';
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

const FOOD_TAGS = ['Open-flame grilled favourites', 'Fries and wing plates', 'Loaded Spag', 'Sides and add-ons'];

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

      <div className="space-y-5 sm:space-y-7">
        <PageHero
          tone="image"
          image="/photos/hostel-table.jpg"
          imageMobile="/photos/hostel-table-mobile.jpg"
          imagePosition="center"
          trail={TRAIL}
          eyebrow="Food & Ordering"
          title="Good food. Made for"
          accent="campus life."
          lead="At Holy Grills, food is where many of our relationships begin. Freshly prepared meals inspired by student preferences, everyday cravings and the joy of sharing good food."
          actions={
            <>
              <Link to="/menu" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                <Flame className="h-4 w-4" aria-hidden="true" /> Open the menu
              </Link>
              <Link to="/track-orders" className="inline-flex items-center gap-1.5 rounded-full border border-white/30 px-5 py-3 text-sm font-bold text-white">
                Track an order
              </Link>
            </>
          }
          footnotes="Order as a guest — no account needed to check out."
        />

        <div className="-mt-1 flex flex-wrap gap-2">
          {FOOD_TAGS.map((tag) => (
            <Chip key={tag}>{tag}</Chip>
          ))}
        </div>

        {/* LIVE MENU */}
        <section aria-labelledby="menu-preview-heading">
          <SectionHead
            eyebrow="Our food"
            title={campusName ? `What is on at ${campusName}` : 'The live menu'}
            lead="Names, prices, photos and availability below come straight from the live menu. The menu page always has the current list for your campus."
            action={<Link to="/menu" className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2.5 text-xs font-bold text-foreground hover:border-primary/40">Sort by category <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>}
          />

          {categories.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {categories.map((category) => (
                <li key={category.id} className="rounded-full border border-border bg-muted/50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                  {category.name}
                </li>
              ))}
            </ul>
          )}

          {items.length > 0 ? (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => (
                <ImageTile
                  key={item.id}
                  to={`/menu/${item.id}`}
                  image={menuImage(item.image_url, 520)}
                  alt={item.name}
                  kicker={item.is_available === false || item.is_sold_out ? 'Unavailable' : 'Available now'}
                  title={item.name}
                  body={item.description || undefined}
                  meta={<span className="font-extrabold text-white">{formatNaira(item.price)}</span>}
                />
              ))}
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-3xl border border-border bg-card shadow-card">
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="max-w-xl">
                  <Chip><ShoppingBag className="h-3 w-3" aria-hidden="true" /> Live list</Chip>
                  <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                    {!campusId
                      ? 'Choose your campus on the menu page and the live list will load for it.'
                      : loading
                        ? 'Loading the current menu…'
                        : failed
                          ? 'The menu could not be read just now. The live menu page will retry when it opens.'
                          : 'Nothing is listed at this moment. Prices and availability always come from the kitchen.'}
                  </p>
                </div>
                <Link to="/menu" className="shrink-0 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                  Open the live menu
                </Link>
              </div>
            </div>
          )}
        </section>

        {/* SIGNATURE */}
        <Bed tone="cream" id="loaded-spag">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            <div className="relative lg:col-span-5">
              <div className="overflow-hidden rounded-3xl border border-border shadow-card">
                <img src="/photos/hostel-feast.jpg" alt="Students sharing a Holy Grills meal around a table" loading="lazy" decoding="async" className="h-56 w-full object-cover sm:h-64" />
              </div>
              <MascotStandee mascot="thinking" className="absolute -bottom-6 -right-3 w-20 sm:w-24" alt="Holy Grills mascot thinking" />
            </div>
            <div className="lg:col-span-7">
              <Chip>Signature</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold text-foreground sm:text-2xl">Loaded Spag</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {APP_CONFIG.brand.signatureDish.description}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                It combines spaghetti with ingredients including beef, hot dogs, plantain and vegetables to create a
                more substantial meal. Current price, options and availability are shown on the live menu.
              </p>
              <Link to="/menu" className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                See it on the menu <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </Bed>

        {/* HOW TO ORDER */}
        <section id="how-to-order" aria-labelledby="how-to-order-heading" className="scroll-mt-24">
          <SectionHead
            eyebrow="How to order"
            title="From the menu to your plate."
            lead="Eight steps, in the order you will meet them. Nothing here needs an account until you want history and rewards."
          />
          <div className="mt-4">
            <StepRail steps={ORDER_STEPS} />
          </div>
          <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-primary/25 bg-primary/[0.06] px-4 py-3 text-sm text-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              You can order as a guest — no account needed to check out. An account is only required for order
              history, Holy Points and rewards.
            </span>
          </div>
        </section>

        {/* AVAILABILITY */}
        <Bed tone="dark" id="windows">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <Chip tone="dark">Availability</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold text-white sm:text-2xl">Ordering windows and delivery.</h2>
              <p className="mt-2 text-sm leading-relaxed text-beige-soft/85">
                Opening windows, delivery areas and fees are set by the kitchen for each campus and are shown while
                you order — on the menu page, in the cart and at checkout. They can differ from day to day, so the
                platform (not this page) is the source of truth.
              </p>
              <p className="mt-2 text-sm leading-relaxed text-beige-soft/85">
                Already ordered? Track it with the order number and tracking code from your confirmation email.
              </p>
              <Link to="/track-orders" className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-white/30 px-5 py-3 text-sm font-bold text-white">
                Track an order <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <div className="lg:col-span-5">
              <PullQuote cite="How the kitchen works" invert>
                Prices, options and windows come from the kitchen — the page you ordered on is never the source of truth.
              </PullQuote>
            </div>
          </div>
        </Bed>

        <CTAPanel
          title="Hungry now?"
          body="The live menu shows what is available today, for your campus, at the price the kitchen is selling it."
          primary={{ to: '/menu', label: 'Order Food' }}
          secondary={{ to: '/track-orders', label: 'Track an order' }}
          mascot={<MascotStandee mascot="hips" className="w-24 sm:w-32" alt="Holy Grills mascot" />}
        />
      </div>
    </>
  );
}

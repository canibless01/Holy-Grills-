import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Flame } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { ActionLink, Card, Chip, CTAStrip, ImageBand, Notice, PageHead, Section, Steps, Thumb } from '@/components/public/PublicUI';
import { useCampus } from '@/lib/campusContext';
import { liveApi } from '@/lib/liveApi';
import { formatNaira } from '@/lib/hgUtils';
import { menuImage } from '@/lib/menuImages';
import { PUBLIC_IMAGES } from '@/config/publicImages';
import APP_CONFIG from '@/config/app.config';

const META = metaForPath('/food');
const TRAIL = trailFor(META.path);

const ORDER_STEPS = [
  'Open the menu and pick your campus.',
  'Choose a meal, then any options it comes with.',
  'Add it to your cart and check the total.',
  'Tell us where to bring it.',
  'Pay with wallet or card.',
  'Track it with the code we send you.',
];

/**
 * Food — the public food page.
 *
 * Same shape as the app's menu: a header, a live list of what the kitchen is
 * actually selling for the visitor's campus, then how ordering works. Prices,
 * photos and availability come from the API; if it does not answer, the page
 * keeps its copy and points at the live menu instead of showing an empty rail.
 */
export default function FoodOrdering() {
  const { campusId, campuses } = useCampus();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!campusId) { setItems([]); return; }
    let live = true;
    setLoading(true);
    liveApi.menu
      .getItems({ campus_id: campusId, available_only: 'true' })
      .then((response: any) => {
        if (!live) return;
        setItems((response?.items || []).filter((item: any) => item.is_available !== false && !item.is_sold_out).slice(0, 6));
      })
      .catch(() => { if (live) setItems([]); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [campusId]);

  const campusName = campuses?.find((campus: any) => campus.id === campusId)?.name || '';

  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="Food & Ordering"
          title="Good food, made for campus life."
          lead="Open-flame grills, loaded plates and sides — cooked to order, delivered around campus."
          trail={TRAIL}
          actions={
            <>
              <ActionLink to="/menu">Open the menu</ActionLink>
              <ActionLink to="/track-orders" variant="outline">Track an order</ActionLink>
            </>
          }
        />

        <ImageBand image={PUBLIC_IMAGES.food} ratio="h-44 sm:h-56">
          <Chip variant="glass"><Flame className="h-3 w-3" aria-hidden="true" /> Cooked over open fire</Chip>
          <p className="mt-1.5 font-heading text-lg font-extrabold text-white sm:text-xl">Marinated deep. Cooked hard. Basted to the end.</p>
        </ImageBand>

        <Section
          eyebrow="Today"
          title={campusName ? `On the menu at ${campusName}` : 'On the menu today'}
          sub="Prices and availability come straight from the kitchen."
          action={<Link to="/menu" className="text-xs font-bold text-primary">Full menu</Link>}
        >
          {items.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {items.map((item) => (
                <Link key={item.id} to={`/menu/${item.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
                  <Thumb src={menuImage(item.image_url, 400)} alt={item.name} className="aspect-square" />
                  <div className="flex flex-1 flex-col p-3">
                    <p className="text-sm font-bold leading-snug text-foreground">{item.name}</p>
                    <p className="mt-auto pt-1 text-xs font-semibold text-primary">{formatNaira(item.price)}</p>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <Card className="p-4">
              <p className="text-sm leading-relaxed text-muted-foreground">
                {!campusId
                  ? 'Pick your campus on the menu and the live list loads for it.'
                  : loading
                    ? 'Checking what the kitchen has available…'
                    : 'The live list is not loading right now. The menu page is always the source of truth.'}
              </p>
              <Link to="/menu" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary">
                Open the live menu <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Card>
          )}
        </Section>

        <Section eyebrow="The signature" title="Loaded Spag">
          <div className="grid gap-3 sm:grid-cols-12 sm:items-center">
            <div className="sm:col-span-5">
              <ImageBand image={PUBLIC_IMAGES.loadedSpag} ratio="aspect-[4/3]" />
            </div>
            <div className="sm:col-span-7">
              <p className="text-sm leading-relaxed text-muted-foreground">{APP_CONFIG.brand.signatureDish.description}</p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Built to actually fill you up. Today&rsquo;s price and options are on the menu.
              </p>
              <Link to="/menu" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
                See it on the menu <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </Section>

        <Section eyebrow="How to order" title="Six steps, no account needed">
          <Steps steps={ORDER_STEPS} />
          <div className="mt-2.5">
            <Notice>
              You can check out as a guest. An account is only needed for order history, Holy Points and rewards.
            </Notice>
          </div>
        </Section>

        <Section eyebrow="Delivery" title="When we deliver, and how far">
          <Card className="p-4 text-sm leading-relaxed text-muted-foreground">
            Opening times, delivery areas and fees are set by the kitchen per campus and shown while you order — on the
            menu, in the cart and at checkout. They can change day to day, so the checkout total is the one that counts.
          </Card>
        </Section>

        <CTAStrip
          title="Hungry now?"
          body="The live menu shows what is available today, at the price the kitchen is selling it."
          primary={{ to: '/menu', label: 'Order Food' }}
          secondary={{ to: '/track-orders', label: 'Track an order' }}
        />
      </div>
    </>
  );
}

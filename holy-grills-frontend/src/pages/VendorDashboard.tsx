import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, ShoppingBag, ArrowLeft, RefreshCw } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { msg } from '@/lib/messages';

const META = metaForPath('/vendor');

// The database calls a hand-made item "manual". A seller just wants to know
// what kind of thing it is.
const KINDS: Record<string, string> = {
  manual: 'Made to order',
  subscription: 'Service',
  code: 'Access code',
  digital_code: 'Digital code',
  voucher: 'Voucher',
};
const kind = (t?: string) => (t ? KINDS[t] || t : '');

type Invitation = { id: string; title: string; price: number; status?: string; listing_type?: string };
type VendorOrder = {
  purchase_id: string; status: string; created_at: string; is_fulfilled: boolean;
  quantity?: number; title: string; price: number; buyer: string;
};

const naira = (value: number) => `₦${Number(value || 0).toLocaleString('en-NG')}`;
const when = (raw: string) => {
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
};

/**
 * A seller's own shelf and orders.
 *
 * This is what makes the marketplace more than one shop: a vendor approved from
 * the Sell form gets a listing here, and every purchase of it appears with the
 * buyer's first name — enough to fulfil the order, nothing more.
 *
 * Who a vendor is comes from the email the admin approved, matched on the server
 * against the listing. There is no vendor id in the URL, so nobody can look at
 * somebody else's orders by changing it.
 */
export default function VendorDashboard() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [listings, setListings] = useState<Invitation[]>([]);
  const [orders, setOrders] = useState<VendorOrder[]>([]);
  const [isVendor, setIsVendor] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const data: any = await liveApi.marketplace.vendorOrders();
      setListings(Array.isArray(data?.listings) ? data.listings : []);
      setOrders(Array.isArray(data?.orders) ? data.orders : []);
      setIsVendor(!!data?.is_vendor);
    } catch (err: any) {
      setError(err?.message || msg('FE_VENDOR_LOAD_FAILED', 'Your seller page could not open. Try again in a moment.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const back = (
    <Link to="/marketplace" className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />{msg('FE_VENDOR_BACK', 'Back to the marketplace')}
    </Link>
  );

  if (loading) {
    return <div className="mx-auto max-w-4xl space-y-3 px-4 py-6" role="status" aria-label={msg('FE_VENDOR_LOADING', 'Getting your shelf ready…')}>
      <div className="h-24 animate-pulse rounded-2xl bg-secondary" />
      <div className="h-40 animate-pulse rounded-2xl bg-secondary" />
    </div>;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-3 px-4 py-6">
      <SEO {...META} />
      {back}

      {error && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <p role="alert" className="text-sm">{error}</p>
          <button onClick={() => void load()} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-bold">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />{msg('FE_VENDOR_RETRY', 'Try again')}
          </button>
        </section>
      )}

      {/* Said before anything else, because a seller who is not selling yet should
          know why the page is empty rather than think it is broken. */}
      {!error && !isVendor && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <h1 className="font-heading text-base font-extrabold">{msg('FE_VENDOR_NOT_YET_TITLE', 'You are not selling yet')}</h1>
          <p className="mt-1 text-xs leading-snug text-muted-foreground">
            {msg('FE_VENDOR_NOT_YET_BODY', 'Send your details from the marketplace and an admin reviews them. Once approved, your item goes on sale here and orders will show up on this page.')}
          </p>
          <Link to="/marketplace" className="mt-2 inline-block rounded-lg bg-primary px-3 py-1.5 text-xs font-extrabold text-white">
            {msg('FE_VENDOR_START', 'Offer something on the marketplace')}
          </Link>
        </section>
      )}

      {!error && isVendor && (
        <>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <section className="rounded-2xl border border-border bg-card p-3.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">{msg('FE_VENDOR_ON_SALE', 'On sale')}</p>
              <p className="mt-1 font-heading text-xl font-extrabold tabular-nums">{listings.length}</p>
            </section>
            <section className="rounded-2xl border border-border bg-card p-3.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">{msg('FE_VENDOR_ORDERS', 'Orders')}</p>
              <p className="mt-1 font-heading text-xl font-extrabold tabular-nums">{orders.length}</p>
            </section>
            <section className="rounded-2xl border border-border bg-card p-3.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wide text-muted-foreground">{msg('FE_VENDOR_TO_FULFIL', 'Still to hand over')}</p>
              <p className="mt-1 font-heading text-xl font-extrabold tabular-nums">{orders.filter((o) => !o.is_fulfilled).length}</p>
            </section>
          </div>

          <section className="rounded-2xl border border-border bg-card p-3.5">
            <h2 className="flex items-center gap-1.5 font-heading text-sm font-extrabold">
              <Package className="h-4 w-4" aria-hidden="true" />{msg('FE_VENDOR_SHELF', 'Your shelf')}
            </h2>
            <ul className="mt-2 divide-y divide-border">
              {listings.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-bold">{l.title}</p>
                    <p className="text-[10px] text-muted-foreground">{kind(l.listing_type)}</p>
                  </div>
                  <span className="shrink-0 text-[12px] font-extrabold tabular-nums">{naira(l.price)}</span>
                </li>
              ))}
              {listings.length === 0 && <li className="py-2 text-xs text-muted-foreground">{msg('FE_VENDOR_EMPTY_SHELF', 'Nothing on sale yet.')}</li>}
            </ul>
          </section>

          <section className="rounded-2xl border border-border bg-card p-3.5">
            <h2 className="flex items-center gap-1.5 font-heading text-sm font-extrabold">
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />{msg('FE_VENDOR_ORDERS_TITLE', 'Orders for you')}
            </h2>
            <ul className="mt-2 divide-y divide-border">
              {orders.map((o) => (
                <li key={o.purchase_id} className="py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-bold">{o.title}{o.quantity && o.quantity > 1 ? ` × ${o.quantity}` : ''}</p>
                      <p className="text-[10px] text-muted-foreground">{o.buyer} · {when(o.created_at)} · {o.status}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[12px] font-extrabold tabular-nums">{naira(o.price)}</p>
                      <p className={`text-[10px] font-bold ${o.is_fulfilled ? 'text-success' : 'text-amber-700'}`}>
                        {o.is_fulfilled ? msg('FE_VENDOR_HANDED', 'Handed over') : msg('FE_VENDOR_PENDING', 'To hand over')}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
              {orders.length === 0 && <li className="py-2 text-xs text-muted-foreground">{msg('FE_VENDOR_NO_ORDERS', 'No orders yet. When somebody buys from you, it appears here with their name.')}</li>}
            </ul>
          </section>
        </>
      )}

    </div>
  );
}

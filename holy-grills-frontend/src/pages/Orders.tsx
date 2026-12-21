import { useState, useEffect } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Package, Flame } from 'lucide-react';
import { mockApi } from '@/lib/mockApi';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { formatNaira, timeAgo, ORDER_STATUS_LABELS, ORDER_STATUS_COLORS } from '@/lib/hgUtils';
import { fadeUp, staggerContainer } from '@/lib/animationPresets';
import MascotStandee from '@/components/mascot/MascotStandee';

function OrderCard({ order, onClick, active = false }) {
  return (
    <motion.button
      variants={fadeUp}
      onClick={onClick}
      whileTap={{ scale: 0.98 }}
      className={`w-full text-left rounded-2xl border p-4 transition-all ${active ? 'bg-primary/5 border-primary/30' : 'bg-card border-border hover:border-primary/30 hover:shadow-card'}`}
    >
      <div className="flex items-center justify-between mb-2">
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${ORDER_STATUS_COLORS[order.status] || 'bg-muted text-muted-foreground'}`}>
          {ORDER_STATUS_LABELS[order.status] || order.status}
        </span>
        <span className="text-xs text-muted-foreground">{timeAgo(order.created_at)}</span>
      </div>
      <div className="flex items-center gap-1.5 mb-2 flex-wrap">
        {(order.order_items || []).slice(0, 3).map((item, i) => (
          <span key={i} className="text-xs text-muted-foreground">
            {item.quantity}× {item.name_snapshot}{i < Math.min(order.order_items.length, 3) - 1 ? ',' : ''}
          </span>
        ))}
        {order.order_items?.length > 3 && <span className="text-xs text-muted-foreground">+{order.order_items.length - 3}</span>}
      </div>
      <div className="flex items-center justify-between">
        <span className="font-heading font-bold text-foreground">{formatNaira(order.total_amount)}</span>
        {order.hp_earned > 0 && (
          <span className="flex items-center gap-1 text-xs font-bold text-primary">
            <Flame className="w-3 h-3" />+{order.hp_earned} HP
          </span>
        )}
      </div>
    </motion.button>
  );
}

// Guests are redirected to /track-orders, which carries the guest tracking
// experience (order number + tracking code lookup + saved guest orders). This
// page only serves the authenticated order history.
export default function Orders() {
  const navigate = useNavigate();
  const { isAuthenticated, user } = useHolyGrill();
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState([]);
  const [view, setView] = useState('all');
  const [activeOrders, setActiveOrders] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) { setLoading(false); return; }
    let current = true;
    setLoading(true); setLoadError('');
    const load = async () => {
      try {
        const [all, active] = await Promise.all([
          mockApi.orders.list({ limit: 20 }),
          mockApi.orders.getActive().catch(() => []),
        ]);
        if (!current) return;
        setOrders(all);
        setActiveOrders(Array.isArray(active) ? active : (active ? [active] : []));
      } catch (e) { if (current) setLoadError(e.message || 'Your orders could not load. Please try again.'); }
      if (current) setLoading(false);
    };
    load();
    return () => { current = false; };
  }, [isAuthenticated, user?.id, retry]);

  if (!isAuthenticated) return <Navigate to="/track-orders" replace />;

  if (loading) {
    return (
      <div className="space-y-3 animate-fade-in">
        <div className="h-8 w-32 bg-muted rounded animate-pulse" />
        <div className="flex gap-2">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-8 w-20 bg-muted rounded-full animate-pulse" />)}
        </div>
        {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-24 bg-muted rounded-2xl animate-pulse" />)}
      </div>
    );
  }

  const liveActive = activeOrders.length > 0
    ? activeOrders
    : orders.filter((o) => !['delivered', 'cancelled', 'refunded'].includes(o.status));
  const pastOrders = orders.filter((o) => ['delivered', 'cancelled', 'refunded'].includes(o.status));

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <span className="hg-eyebrow">Your history</span>
          <h1 className="font-heading font-bold text-xl text-foreground mt-0.5">My Orders</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Every plate, remembered.</p>
        </div>
        <motion.button
          whileTap={{ scale: 0.95 }}
          onClick={() => navigate('/track-orders')}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-cta text-white text-xs font-bold shadow-glow"
        >
          <Package className="w-3.5 h-3.5" /> Track Orders
        </motion.button>
      </div>

      {/* Two views, not five date buckets. Active is the one a student opens
          this page for, so it gets the first slot and a live count. */}
      <div className="grid grid-cols-2 gap-2">
        {[
          { id: 'active', label: 'Active', count: liveActive.length, from: 'from-primary/10', ring: 'border-primary/30' },
          { id: 'all', label: 'All orders', count: orders.length, from: 'from-secondary/60', ring: 'border-border' },
        ].map((option) => (
          <button
            key={option.id}
            onClick={() => setView(option.id)}
            aria-pressed={view === option.id}
            className={`rounded-2xl border p-3 text-left transition-all ${
              view === option.id ? `${option.ring} bg-gradient-to-br ${option.from} to-transparent shadow-sm` : 'border-border bg-card'
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{option.label}</div>
            <div className={`font-heading text-xl font-extrabold tabular-nums ${view === option.id ? 'text-primary' : 'text-foreground'}`}>
              {option.count}
            </div>
          </button>
        ))}
      </div>

      {/* Active Orders */}
      {loadError && <div role="alert" className="rounded-2xl border border-border p-4 text-sm">
        <p>{loadError}</p><button onClick={() => setRetry(n => n + 1)} className="mt-2 font-bold text-primary underline">Retry orders</button>
      </div>}
      {liveActive.length > 0 && (
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">Active Orders</h2>
          <motion.div variants={staggerContainer(0.05)} initial="hidden" animate="show" className="space-y-2">
            {liveActive.map((order) => (
              <OrderCard key={order.id} order={order} onClick={() => navigate(`/orders/${order.id}`)} active />
            ))}
          </motion.div>
        </div>
      )}

      {view === 'active' && liveActive.length === 0 && !loadError && (
        <div className="rounded-2xl border border-border bg-card p-6 text-center">
          <Package className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="mt-2 text-sm font-bold text-foreground">Nothing on the way</p>
          <p className="text-xs text-muted-foreground">Every order has landed. The all orders view has your history.</p>
          <button onClick={() => setView('all')} className="mt-3 rounded-xl bg-gradient-cta px-4 py-2 text-xs font-bold text-white shadow-glow">See all orders</button>
        </div>
      )}

      {/* Past Orders */}
      {view === 'all' && (
      <div>
        {pastOrders.length > 0 && (
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">Past Orders</h2>
        )}
        {pastOrders.length === 0 && liveActive.length === 0 && !loadError ? (
          <div className="text-center py-12 space-y-3">
            <MascotStandee mascot="waving" className="w-32 h-32 mx-auto" alt="No orders in this period" />
            <p className="text-sm text-muted-foreground">No orders yet.</p>
            <button onClick={() => navigate('/menu')} className="px-4 py-2 rounded-xl bg-gradient-cta text-white text-xs font-bold shadow-glow">Browse Menu</button>
          </div>
        ) : (
          <motion.div variants={staggerContainer(0.05)} initial="hidden" animate="show" className="space-y-2">
            {pastOrders.map((order) => (
              <OrderCard key={order.id} order={order} onClick={() => navigate(`/orders/${order.id}`)} />
            ))}
          </motion.div>
        )}
      </div>
      )}
    </div>
  );
}

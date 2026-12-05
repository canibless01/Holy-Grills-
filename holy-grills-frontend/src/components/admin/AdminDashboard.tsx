import EngagementInsights from './EngagementInsights';
import EcosystemReports from './EcosystemReports';
import { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { ResponsiveContainer, PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import {
  Package, DollarSign, Activity, CheckCircle2, Flame, TrendingUp, Truck, Clock,
  RefreshCw, BarChart3, Gauge, AlertCircle, UtensilsCrossed, Users,
} from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { formatNaira } from '@/lib/hgUtils';
import { Card, Skeleton, StatTile, EmptyState, SectionTitle, Pill, body } from './ui/AdminKit';
import { msg } from '@/lib/messages';
import { watCalendarDay } from '@/lib/watCalendar';

const FLAME = ['#E70E0E', '#F2B84B', '#FF9500', '#6A1F00', '#A8301A', '#C47B3A'];
const STATUS_COLORS = ['#94a3b8', '#E70E0E', '#F2B84B', '#3b82f6', '#06b6d4', '#22c55e'];

const todayStr = () => watCalendarDay();
const daysAgoStr = (n) => watCalendarDay(-n);

// Dashboard Overview — GET /analytics/dashboard (today's pipeline, batch
// status, revenue snapshot) + /analytics/sales|users|items (30d) +
// /analytics/hp via admin.getAnalyticsHp + /menu/kitchen-capacity.
// Auto-refreshes every 30s. Every field is guarded — live values render
// where the shape matches, unavailable values stay distinct from confirmed zeros.
export default function AdminDashboard() {
  const [data, setData] = useState(null);
  const [sales, setSales] = useState(null);
  const [users, setUsers] = useState(null);
  const [hp, setHp] = useState(null);
  const [items, setItems] = useState([]);
  const [capacity, setCapacity] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [initialPending, setInitialPending] = useState(() => new Set(['dashboard', 'sales', 'users', 'hp', 'items', 'capacity']));
  const pending = useRef(false);
  const mounted = useRef(false);
  const failedFeeds = useRef(new Set<string>());

  const load = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    const range = { from_date: daysAgoStr(29), to_date: todayStr() };
    const feeds = [
      ['dashboard', () => liveApi.analytics.dashboard(), value => setData(body(value))],
      ['sales', () => liveApi.analytics.sales(range), value => setSales(body(value))],
      ['users', () => liveApi.analytics.users(range), value => setUsers(body(value))],
      ['hp', () => liveApi.admin.getAnalyticsHp(range), value => setHp(value)],
      ['items', () => liveApi.analytics.items(range), value => { const v = body(value); setItems(Array.isArray(v) ? v : (v?.items || [])); }],
      ['capacity', () => liveApi.menu.getKitchenCapacity(), value => setCapacity(body(value))],
    ] as const;
    await Promise.allSettled(feeds.map(async ([key, read, commit]) => {
      try {
        const value = await read();
        if (!mounted.current) return;
        commit(value);
        failedFeeds.current.delete(key);
        setLastUpdated(new Date());
      } catch {
        if (mounted.current) failedFeeds.current.add(key);
      } finally {
        if (mounted.current) {
          setInitialPending(previous => { const next = new Set(previous); next.delete(key); return next; });
          setLoadError(failedFeeds.current.size > 0);
          if (key === 'dashboard') setLoading(false);
        }
      }
    }));
    pending.current = false;
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    const interval = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { mounted.current = false; clearInterval(interval); window.removeEventListener('focus', refresh); };
  }, [load]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
        </div>
        <div className="grid lg:grid-cols-2 gap-4">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
        <Skeleton className="h-24" />
      </div>
    );
  }

  const nothingLoaded = !data && !sales && !users && !hp && items.length === 0 && !capacity;
  if (loadError && nothingLoaded) {
    return (
      <Card>
        <EmptyState
          icon={AlertCircle}
          title={msg('FE_PLATFORM_LOAD_FAILED', "We couldn't load this page. Please try again.")}
          action={
            <button onClick={load} className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary text-white text-xs font-bold active:scale-95 transition">
              <RefreshCw className="w-3.5 h-3.5" /> {msg('FE_PLATFORM_RETRY', 'Retry')}
            </button>
          }
        />
      </Card>
    );
  }

  const d = data || {};
  // Partial-failure strip — data is on screen, but some refreshes failed.
  const partialWarning = loadError && !nothingLoaded;
  const stats = [
    { label: 'Orders Today', value: data ? (d.total_orders ?? d.today?.total_orders ?? 0) : '—', icon: Package, iconClass: 'text-primary', iconBg: 'bg-primary/10' },
    { label: 'Revenue Delivered (Today)', value: data ? formatNaira(d.revenue_delivered ?? d.today?.revenue_delivered ?? 0) : '—', icon: DollarSign, iconClass: 'text-success', iconBg: 'bg-success/15' },
    { label: 'Active Orders', value: data ? (d.active_orders ?? d.today?.active_orders ?? 0) : '—', icon: Activity, iconClass: 'text-accent-foreground', iconBg: 'bg-accent/25' },
    { label: 'Delivered Today', value: data ? (d.delivered_orders ?? d.today?.delivered_orders ?? 0) : '—', icon: CheckCircle2, iconClass: 'text-success', iconBg: 'bg-success/15' },
  ];

  const statusData = Object.entries(d.orders_by_status ?? d.today?.orders_by_status ?? {})
    .map(([name, value], i) => ({ name: name.replace(/_/g, ' '), value: Number(value) || 0, fill: STATUS_COLORS[i % STATUS_COLORS.length] }));
  const paymentData = Object.entries(d.orders_by_payment_method ?? d.today?.orders_by_payment_method ?? {})
    .map(([name, value]) => ({ name, value }));
  const itemsData = items.slice(0, 6).map((it) => ({
    name: (it.name_snapshot || it.item_name || it.name || '').replace(/🔥/g, '').trim(),
    quantity: it.qty_sold ?? it.total_quantity ?? it.quantity ?? 0,
  }));
  const tiers = users?.tier_breakdown ?? users?.tier_distribution ?? hp?.tier_distribution ?? {};
  const tierEntries = Array.isArray(tiers) ? tiers.map(t => [t.tier ?? t.name ?? t.slug, t.count]) : Object.entries(tiers);
  const tierData = tierEntries.map(([name, value], i) => ({ name: String(name), value: Number(value) || 0, fill: FLAME[i % FLAME.length] }));
  const pipeline = d.delivery_pipeline ?? d;
  const opsOpenWindows = data ? (pipeline.open_windows ?? []).length : '—';
  const opsActiveBatches = data ? (pipeline.active_batches ?? []).length : '—';
  const opsUnassigned = data ? (pipeline.unassigned_orders ?? 0) : '—';
  const unavailable = msg('FE_ADMIN_DASHBOARD_FEED_UNAVAILABLE', 'This insight could not be loaded. Retry to refresh it.');
  const dailyCapacity = capacity ? (capacity.daily_order_capacity ?? capacity.daily_capacity ?? capacity.max_daily_orders ?? null) : null;

  return (
    <div className="space-y-4">
      {/* Partial-failure strip — the page still shows every tile that loaded;
          only the failed refreshes are called out, with a manual retry. */}
      {partialWarning && (
        <div role="alert" className="rounded-2xl tone-warn border border-warn/40 p-3 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {msg('FE_ADMIN_DASHBOARD_PARTIAL_FAILED', 'Some insights could not refresh. Previously loaded values are retained.')}
          </span>
          <button onClick={load} className="px-3 py-1.5 rounded-full bg-warn text-white text-[11px] font-bold shrink-0 flex items-center gap-1">
            <RefreshCw className="w-3 h-3" /> {msg('FE_PLATFORM_RETRY', 'Retry')}
          </button>
        </div>
      )}
      {/* Header strip */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-primary" />
          <span className="hg-eyebrow">Today, at a glance</span>
        </div>
        <div className="flex items-center gap-2">
          <Pill tone="green">
            <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" /> Auto-refresh 30s
          </Pill>
          {lastUpdated && <span className="text-[10px] font-semibold text-muted-foreground">Updated {lastUpdated.toLocaleTimeString()}</span>}
          <button onClick={load} className="p-2 rounded-xl bg-card border border-border text-muted-foreground hover:text-primary hover:border-primary/40 active:scale-95 transition" title={msg('FE_ADMIN_DASHBOARD_REFRESH', 'Refresh now')} aria-label={msg('FE_ADMIN_DASHBOARD_REFRESH', 'Refresh now')}>
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s, i) => (
          <motion.div key={s.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05, duration: 0.3 }}>
            <StatTile {...s} />
          </motion.div>
        ))}
      </div>

      {initialPending.has('users') ? <Skeleton className="h-48" /> : !users ? <div role="alert" className="rounded-2xl border border-destructive/30 bg-card p-4 text-sm">{unavailable} <button onClick={load} className="text-primary font-bold underline">{msg('FE_LOOKUP_RETRY', 'Retry')}</button></div> : <EngagementInsights data={users} compact />}
      <EcosystemReports />

      {/* 30d sales summary */}
      <Card className="p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <SectionTitle icon={TrendingUp} title="Sales — last 30 days (delivered)" sub="GET /analytics/sales summary" />
          <div className="text-right">
            <div className="font-heading font-extrabold text-xl text-foreground">{sales ? formatNaira(sales.total_revenue ?? 0) : '—'}</div>
            <div className="text-xs text-muted-foreground font-semibold">{sales ? `${sales.order_count ?? 0} orders · AOV ${formatNaira(sales.average_order_value ?? sales.avg_order_value ?? 0)}` : initialPending.has('sales') ? 'Loading sales…' : 'Sales summary unavailable'}</div>
          </div>
        </div>
      </Card>

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-5">
          <SectionTitle icon={Package} title="Orders by Status" sub="Today" />
          {!data ? (initialPending.has('dashboard') ? <Skeleton className="mt-3 h-52" /> : <p className="mt-3 text-sm text-muted-foreground">{unavailable}</p>) : statusData.length === 0 ? (
            <EmptyState icon={Package} title="No orders today" body="The pipeline will light up as orders arrive." />
          ) : (
            <>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={statusData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={52} outerRadius={80} paddingAngle={2}>
                      {statusData.map((e, i) => <Cell key={i} fill={e.fill} />)}
                    </Pie>
                    <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid hsl(36 35% 82%)' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-1.5 mt-2">
                {statusData.map((s) => (
                  <div key={s.name} className="flex items-center gap-1.5 text-xs">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.fill }} />
                    <span className="capitalize text-muted-foreground truncate">{s.name}</span>
                    <span className="font-extrabold text-foreground ml-auto">{s.value}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>

        <Card className="p-5">
          <SectionTitle icon={DollarSign} title="Payment Methods" sub="Today" />
          {!data ? (initialPending.has('dashboard') ? <Skeleton className="mt-3 h-52" /> : <p className="mt-3 text-sm text-muted-foreground">{unavailable}</p>) : paymentData.length === 0 ? (
            <EmptyState icon={DollarSign} title="No payments today" />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={paymentData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(36 35% 82%)" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'hsl(18 30% 35%)' }} />
                  <YAxis tick={{ fontSize: 11, fill: 'hsl(18 30% 35%)' }} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid hsl(36 35% 82%)' }} />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                    {paymentData.map((_, i) => <Cell key={i} fill={FLAME[i % FLAME.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-5">
          <SectionTitle icon={UtensilsCrossed} title="Top Items" sub="30d delivered · GET /analytics/items" />
          {initialPending.has('items') ? <Skeleton className="mt-3 h-56" /> : failedFeeds.current.has('items') && !itemsData.length ? <p className="mt-3 text-sm text-muted-foreground">{unavailable}</p> : itemsData.length === 0 ? (
            <EmptyState icon={UtensilsCrossed} title="No item sales yet" body="Item performance appears once orders are delivered." />
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={itemsData} layout="vertical" margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(36 35% 82%)" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: 'hsl(18 30% 35%)' }} allowDecimals={false} />
                  <YAxis type="category" dataKey="name" width={90} tick={{ fontSize: 10, fill: 'hsl(18 30% 35%)' }} />
                  <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid hsl(36 35% 82%)' }} />
                  <Bar dataKey="quantity" radius={[0, 6, 6, 0]} fill="#E70E0E" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <SectionTitle icon={Flame} title="Users by Tier" sub="GET /analytics/users" />
            {!users && !hp && (initialPending.has('users') || initialPending.has('hp')) ? <Skeleton className="mt-3 h-36" /> : !users && !hp ? <p className="mt-3 text-sm text-muted-foreground">{unavailable}</p> : tierData.length === 0 ? (
              <EmptyState icon={Users} title="No tier data yet" />
            ) : (
              <div className="flex items-center gap-4">
                <div className="h-36 w-36 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={tierData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={64} innerRadius={38} paddingAngle={2}>
                        {tierData.map((e, i) => <Cell key={i} fill={e.fill} />)}
                      </Pie>
                      <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid hsl(36 35% 82%)' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex-1 space-y-1.5">
                  {tierData.map((t) => (
                    <div key={t.name} className="flex items-center gap-2 text-xs">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: t.fill }} />
                      <span className="capitalize text-muted-foreground truncate">{t.name}</span>
                      <span className="font-extrabold text-foreground ml-auto">{t.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          {/* HP Economy — /analytics/hp summary */}
          <div className="rounded-2xl bg-gradient-dark p-5 text-white shadow-card">
            <div className="flex items-center gap-2 mb-3">
              <Flame className="w-4 h-4 text-accent" />
              <h3 className="font-extrabold text-sm">HP Economy</h3>
              <span className="ml-auto text-[10px] font-bold text-white/50 uppercase tracking-wide">30d</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><div className="text-white/60 text-[10px] font-bold uppercase tracking-wide">Earned (active)</div><div className="font-extrabold">{hp ? (hp.hp_earned_active ?? 0).toLocaleString() : '—'}</div></div>
              <div><div className="text-white/60 text-[10px] font-bold uppercase tracking-wide">Spent</div><div className="font-extrabold">{hp ? (hp.hp_spent ?? 0).toLocaleString() : '—'}</div></div>
              <div><div className="text-white/60 text-[10px] font-bold uppercase tracking-wide">Expired</div><div className="font-extrabold text-accent">{hp ? (hp.hp_expired ?? 0).toLocaleString() : '—'}</div></div>
              <div><div className="text-white/60 text-[10px] font-bold uppercase tracking-wide">In Circulation</div><div className="font-extrabold">{hp ? (hp.hp_in_circulation ?? 0).toLocaleString() : '—'}</div></div>
            </div>
          </div>
        </div>
      </div>

      {/* Operations snapshot — all from /analytics/dashboard (+ capacity from /menu/kitchen-capacity) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile icon={Clock} label="Open delivery windows" value={opsOpenWindows} iconClass="text-accent-foreground" iconBg="bg-accent/25" />
        <StatTile icon={Truck} label="Active batches" value={opsActiveBatches} iconClass="text-primary" iconBg="bg-primary/10" />
        <StatTile icon={Package} label="Unassigned orders" value={opsUnassigned} iconClass="text-destructive" iconBg="bg-destructive/10" />
        {dailyCapacity != null && (
          <StatTile icon={Gauge} label="Kitchen capacity" value={`${dailyCapacity}/day`} iconClass="text-success" iconBg="bg-success/15" />
        )}
      </div>
    </div>
  );
}

import { NavLink, Outlet } from 'react-router-dom';

/** The existing event and marketplace screens retain their own data and gates. */
export default function Discover() {
  return <div className="space-y-5">
    <header>
      <h1 className="font-heading text-2xl font-extrabold text-foreground">Discover</h1>
      <p className="mt-1 text-sm text-muted-foreground">Find campus events and explore the marketplace.</p>
    </header>
    <nav aria-label="Discover sections" className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
      {[{ to: '/discover/events', label: 'Events' }, { to: '/discover/marketplace', label: 'Marketplace' }].map(item =>
        <NavLink key={item.to} to={item.to} className={({ isActive }) => `rounded-xl px-3 py-2.5 text-center text-sm font-bold transition-colors ${isActive ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'}`}>{item.label}</NavLink>)}
    </nav>
    <Outlet />
  </div>;
}

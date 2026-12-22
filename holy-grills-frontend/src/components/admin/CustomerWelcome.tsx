import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Search, RefreshCw, Eye, RotateCcw, Users, Check } from 'lucide-react';
import { apiClient } from '@/lib/apiClient';
import { msg } from '@/lib/messages';
import { customerWelcomeMessage } from '@/lib/customerWelcome';
import { buildWhatsAppShareUrl } from '@/lib/whatsappShare';
import { isNativeApp } from '@/native/platform';
import { useResumeEffect } from '@/hooks/useResumeEffect';
import { Modal } from './AdminShared';

type Person = { id: string; full_name: string; nickname: string; phone: string; whatsapp_phone: string; created_at: string; shared_at?: string; version?: string };
type Cursor = { at: string; id: string };
type Feed = { people: Person[]; total: number; pending: number; shared: number; has_more: boolean; template: string; updated_at: string | null; campus_name: string };

export default function CustomerWelcome() {
  const [view, setView] = useState<'pending' | 'shared'>('pending');
  const [search, setSearch] = useState(''); const [query, setQuery] = useState('');
  const [cursors, setCursors] = useState<Cursor[]>([]);
  const cursor = cursors[cursors.length - 1];
  const [data, setData] = useState<Feed | null>(null);
  const [template, setTemplate] = useState(''); const [stamp, setStamp] = useState<string | null>(null);
  const dirty = useRef(false); const readKey = useRef('');
  const [loading, setLoading] = useState(false); const [busy, setBusy] = useState('');
  const [error, setError] = useState(''); const [saved, setSaved] = useState(false);
  const [refresh, setRefresh] = useState(0); const [preview, setPreview] = useState<Person | null>(null);
  const [fallback, setFallback] = useState('');
  const requests = useRef(new Map<string, string>());
  const mutation = useRef(false);
  const readVersion = useRef(0);

  useEffect(() => { const timer = setTimeout(() => { setQuery(search.trim()); setCursors([]); }, 250); return () => clearTimeout(timer); }, [search]);
  useResumeEffect(background => { if (background && !mutation.current) setRefresh(value => value + 1); }, []);
  useEffect(() => {
    let active = true;
    const version = readVersion.current;
    const key = JSON.stringify([view, query, cursor]);
    if (readKey.current !== key) { setData(null); readKey.current = key; }
    setLoading(true);
    apiClient.get('/engagement/customers', { view, q: query, ...(cursor ? { after_at: cursor.at, after_id: cursor.id } : {}) }).then(value => {
      if (!active || version !== readVersion.current) return;
      setData(value);
      if (!dirty.current) { setTemplate(value.template); setStamp(value.updated_at); }
    }).catch(failure => { if (active) setError(failure.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [view, query, cursor, refresh]);

  const changeView = (next: typeof view) => { setView(next); setCursors([]); setError(''); };
  const shareOrRestore = async (person: Person, action: 'share' | 'restore') => {
    if (mutation.current) return;
    mutation.current = true; setBusy(person.id); setError(''); setFallback('');
    readVersion.current += 1;
    // Reserve a browser window during the tap. Native Browser.open has no web popup gate.
    let popup: Window | null = null;
    if (action === 'share' && !isNativeApp()) {
      try { popup = window.open('about:blank', '_blank'); if (popup) popup.opener = null; }
      catch { popup = null; }
    }
    const key = `${action}:${person.id}:${person.version || 'new'}`;
    if (!requests.current.has(key)) requests.current.set(key, crypto.randomUUID());
    try {
      const result = await apiClient.post(`/engagement/customers/${person.id}/${action}`, {
        request_id: requests.current.get(key), ...(action === 'restore' ? { expected_version: person.version } : {}),
      });
      if (action === 'share') {
        if (isNativeApp()) {
          try { const { Browser } = await import('@capacitor/browser'); await Browser.open({ url: result.url }); }
          catch { setFallback(result.url); }
        } else if (popup && !popup.closed) popup.location.href = result.url;
        else if (popup?.closed) setFallback(result.url);
        else window.location.assign(result.url);
      }
      setData(previous => previous ? { ...previous, people: previous.people.filter(row => row.id !== person.id),
        pending: previous.pending + (action === 'restore' ? 1 : -1), shared: previous.shared + (action === 'share' ? 1 : -1) } : previous);
      setRefresh(value => value + 1);
    } catch (failure: any) {
      popup?.close(); setError(failure.message);
      if (failure.status === 409 || failure.status === 403) setRefresh(value => value + 1);
    } finally { mutation.current = false; setBusy(''); }
  };
  const save = async () => {
    if (mutation.current) return;
    mutation.current = true; setBusy('template'); setError(''); setSaved(false);
    try {
      const result = await apiClient.put('/engagement/customers/template', { template, expected_updated_at: stamp });
      dirty.current = false; setTemplate(result.template); setStamp(result.updated_at); setSaved(true); setRefresh(value => value + 1);
    } catch (failure: any) { setError(failure.message); }
    finally { mutation.current = false; setBusy(''); }
  };
  const sample = preview || data?.people[0] || { full_name: 'Friend', nickname: '' };
  const valid = (person: Person) => /^[1-9]\d{7,14}$/.test(person.whatsapp_phone || '');
  return <div className="space-y-5 max-w-5xl">
    <header className="flex items-start justify-between gap-4"><div><div className="flex items-center gap-2"><Users className="w-5 h-5 text-primary" /><h1 className="text-xl font-heading font-extrabold">{msg('FE_CUSTOMER_OUTREACH', 'Customer welcome')}</h1></div><p className="text-xs text-muted-foreground mt-2">{msg('FE_CUSTOMER_OUTREACH_INTRO', 'A warm hello. A closer community.')}</p></div><button onClick={() => { setError(''); setRefresh(value => value + 1); }} className="rounded-full border p-2" aria-label={msg('FE_ADMIN_DASHBOARD_REFRESH', 'Refresh now')}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button></header>
    <div className="grid grid-cols-2 gap-3">{(['pending', 'shared'] as const).map(tab => <button key={tab} onClick={() => changeView(tab)} aria-pressed={view === tab} className={`rounded-2xl border p-4 text-left transition-colors ${view === tab ? 'border-primary/40 bg-primary/5' : 'border-border bg-card'}`}><div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">{tab === 'pending' ? <MessageCircle className="w-4 h-4" /> : <Check className="w-4 h-4" />}{tab === 'pending' ? msg('FE_CUSTOMER_OUTREACH_PENDING', 'To welcome') : msg('FE_CUSTOMER_OUTREACH_SHARED', 'Shared')}</div><div className="font-heading font-extrabold text-2xl mt-2 tabular-nums">{data ? data[tab] : '—'}</div></button>)}</div>
    <p className="text-[11px] text-muted-foreground">{msg('FE_CUSTOMER_OUTREACH_NOTE', "Shared records the WhatsApp hand-off, not message delivery. Restore a contact if you didn't send it.")}</p>
    {error && <div role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm">{error} <button className="underline text-primary" onClick={() => { setError(''); setRefresh(value => value + 1); }}>{msg('FE_LOOKUP_RETRY', 'Retry')}</button></div>}
    {fallback && <div className="rounded-xl border border-primary/30 p-3 text-sm space-y-2"><p>{msg('FE_CUSTOMER_OUTREACH_FALLBACK', 'Your message is ready. Open WhatsApp to continue.')}</p><a href={fallback} target="_blank" rel="noopener noreferrer" className="text-primary font-bold">{msg('FE_OUTREACH_WHATSAPP', 'Open WhatsApp')}</a></div>}
    <details className="rounded-2xl border bg-card p-4"><summary className="font-bold text-sm cursor-pointer">{msg('FE_CUSTOMER_OUTREACH_MESSAGE', 'Welcome message')}</summary><div className="mt-4 space-y-3"><p className="text-xs text-muted-foreground">{msg('FE_CUSTOMER_OUTREACH_TOKENS', 'Use {{first_name}}, {{nickname}} or {{name}}.')}</p><textarea aria-label={msg('FE_CUSTOMER_OUTREACH_MESSAGE', 'Welcome message')} rows={8} maxLength={2000} disabled={!data || !!busy} value={template} onChange={event => { dirty.current = true; setSaved(false); setTemplate(event.target.value); }} className="w-full rounded-xl border bg-background p-3 text-sm" /><div className="rounded-xl bg-primary/5 p-4 text-sm whitespace-pre-wrap leading-relaxed">{customerWelcomeMessage(template, sample)}</div><div className="flex flex-wrap gap-3"><button onClick={save} disabled={!data || !!busy} className="rounded-full bg-primary text-white font-bold text-xs px-4 py-2 disabled:opacity-50">{msg('FE_CUSTOMER_OUTREACH_SAVE', 'Save message')}</button><button disabled={!!busy} onClick={() => { dirty.current = false; setRefresh(value => value + 1); }} className="text-xs underline">{msg('FE_CUSTOMER_OUTREACH_RELOAD', 'Reload saved message')}</button></div>{saved && <p role="status" className="text-xs text-primary">{msg('FE_CUSTOMER_OUTREACH_SAVED', 'Welcome message saved.')}</p>}</div></details>
    <div className="relative"><Search className="absolute left-3 top-3 w-4 h-4 text-muted-foreground" /><input aria-label={msg('FE_CUSTOMER_OUTREACH_SEARCH', 'Search name or phone')} placeholder={msg('FE_CUSTOMER_OUTREACH_SEARCH', 'Search name or phone')} maxLength={100} value={search} onChange={event => setSearch(event.target.value)} className="w-full rounded-xl border bg-card pl-10 pr-3 py-2.5 text-sm" /></div>
    {!data && loading && <div role="status" className="grid sm:grid-cols-2 gap-3">{[0,1,2,3].map(i => <div key={i} className="h-36 rounded-2xl bg-muted animate-pulse" />)}</div>}
    {data && <><div className="flex justify-between gap-3 text-xs text-muted-foreground"><span className="font-bold truncate">{data.campus_name}</span><span className="tabular-nums shrink-0">{data.total}</span></div><div className="grid sm:grid-cols-2 gap-3">{data.people.map(person => <article key={person.id} className="rounded-2xl border bg-card p-4 min-w-0 space-y-4"><div className="flex items-start gap-3"><div className="shrink-0 w-10 h-10 flex items-center justify-center rounded-full bg-primary/10 text-primary font-extrabold">{(person.full_name || person.nickname || '?').slice(0,1).toUpperCase()}</div><div className="min-w-0 flex-1"><h2 className="font-bold text-sm break-words">{person.full_name || person.nickname}</h2>{person.nickname && person.nickname !== person.full_name && <p className="text-xs text-muted-foreground break-words">{person.nickname}</p>}<p className="text-xs mt-1 tabular-nums text-muted-foreground">{person.phone || msg('FE_CUSTOMER_OUTREACH_NO_PHONE', 'Phone number unavailable')}</p></div><button onClick={() => setPreview(person)} className="rounded-full border p-2 shrink-0" aria-label={msg('FE_CUSTOMER_OUTREACH_PREVIEW', 'Message preview')}><Eye className="w-4 h-4" /></button></div>
      {view === 'pending' ? <button disabled={!valid(person) || !!busy} onClick={() => { void shareOrRestore(person, 'share'); }} className="w-full flex justify-center items-center gap-2 rounded-full bg-success text-white font-bold text-xs px-4 py-3 disabled:opacity-40"><MessageCircle className="w-4 h-4" />{msg('FE_CUSTOMER_OUTREACH_SHARE', 'Share on WhatsApp')}</button> : <div className="flex flex-wrap items-center gap-3">{valid(person) && <a href={buildWhatsAppShareUrl(customerWelcomeMessage(data.template, person), person.whatsapp_phone)} target="_blank" rel="noopener noreferrer" className="text-success font-bold text-xs">{msg('FE_OUTREACH_WHATSAPP', 'Open WhatsApp')}</a>}<button disabled={!!busy} onClick={() => { void shareOrRestore(person, 'restore'); }} className="flex items-center gap-1.5 text-xs font-bold text-primary disabled:opacity-40"><RotateCcw className="w-3.5 h-3.5" />{msg('FE_CUSTOMER_OUTREACH_RESTORE', 'Restore to welcome list')}</button></div>}
    </article>)}</div>{!data.people.length && <div className="rounded-2xl border border-dashed p-8 text-sm text-center text-muted-foreground">{cursors.length > 0 && data.total > 0 ? msg('FE_CUSTOMER_OUTREACH_EMPTY_PAGE', 'Nothing on this page. Try the previous page.') : query ? msg('FE_CUSTOMER_OUTREACH_NO_MATCH', 'No contacts match this search.') : view === 'pending' ? msg('FE_CUSTOMER_OUTREACH_EMPTY', 'All caught up. New accounts will appear here.') : msg('FE_CUSTOMER_OUTREACH_NO_SHARED', 'No shared contacts yet.')}</div>}
    {(data.has_more || cursors.length > 0) && <div className="flex justify-end items-center gap-3 text-xs"><button disabled={!cursors.length || loading || !!busy} onClick={() => setCursors(values => values.slice(0,-1))} className="rounded-full border px-4 py-2 disabled:opacity-40">{msg('FE_COMMUNITY_PREVIOUS', 'Previous page')}</button><span>{cursors.length + 1}</span><button disabled={!data.has_more || loading || !!busy} onClick={() => { const last = data.people[data.people.length-1]; if (last) setCursors(values => [...values, { at: last.created_at, id: last.id }]); }} className="rounded-full border px-4 py-2 disabled:opacity-40">{msg('FE_COMMUNITY_NEXT', 'Next page')}</button></div>}</>}
    {preview && <Modal open title={msg('FE_CUSTOMER_OUTREACH_PREVIEW', 'Message preview')} onClose={() => setPreview(null)}><div className="space-y-3"><p className="font-bold text-sm">{preview.full_name || preview.nickname}</p><p className="whitespace-pre-wrap text-sm leading-relaxed">{customerWelcomeMessage(template, preview)}</p></div></Modal>}
  </div>;
}

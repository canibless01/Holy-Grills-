import { useCampus } from '@/lib/campusContext';
import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Check, Loader2, MessageCircle, RefreshCw, Save, Search } from 'lucide-react';
import { apiClient } from '@/lib/apiClient';
import { msg } from '@/lib/messages';
import { watCalendarDay } from '@/lib/watCalendar';
import { buildWhatsAppShareUrl } from '@/lib/whatsappShare';
import { normalizeWhatsAppNumber } from '@/lib/valueText';
import { toast } from '@/components/ui/use-toast';

type Status = 'pending' | 'seen' | 'shared';
type Post = { id: string; day: string; status: Status; updated_at: string; caption: string };
type Person = { profile_id: string; full_name: string; nickname?: string; phone?: string; whatsapp_phone?: string; posts: Post[] };
const monday = (value: string) => { const day = new Date(value + 'T12:00:00Z'); day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7); return day.toISOString().slice(0,10); };
const dates = (start: string) => Array.from({length:7}, (_,i) => { const day = new Date(start + 'T12:00:00Z');day.setUTCDate(day.getUTCDate()+i);return day.toISOString().slice(0,10); });
export default function AmbassadorActivityGrid() {
  const { adminCampusId } = useCampus();
  const scope = adminCampusId || 'all';
  const [week,setWeek] = useState(() => monday(watCalendarDay()));
  const [people,setPeople] = useState<Person[]>([]);
  const [loading,setLoading] = useState(true), [error,setError] = useState('');
  const [query,setQuery] = useState(''), [mode,setMode] = useState<Status>('seen');
  const [draft,setDraft] = useState<Record<string,{id:string;status:Status;expected_status:Status;expected_updated_at:string}>>({});
  const [saving,setSaving] = useState(false), [conflict,setConflict] = useState(false), [refresh,setRefresh] = useState(0);
  const generation = useRef(0), lock = useRef(false), requestId = useRef<string|null>(null);
  const changed = Object.keys(draft).length;
  useEffect(() => {
    const version = ++generation.current;
    setLoading(true);setError('');setPeople([]);setDraft({});setConflict(false);requestId.current=null;
    apiClient.get('/ambassadors/staff/activity-grid',{week}).then(data => { if(version===generation.current) setPeople(data.people || []); })
      .catch(failure => { if(version===generation.current)setError(failure.message); })
      .finally(() => { if(version===generation.current)setLoading(false); });
    return () => { generation.current++; };
  },[week,refresh,scope]);
  const reload = () => { setDraft({});setConflict(false);requestId.current=null;setRefresh(value=>value+1); };
  const stage = (posts:Post[]) => {
    if(lock.current||conflict) return;
    requestId.current=null;
    setDraft(previous => {
      const next={...previous};
      const alreadyStaged=posts.some(post=>next[post.id]) && posts.every(post => next[post.id]?.status===mode || (mode==='seen' && post.status==='shared'));
      for(const post of posts) {
        if(alreadyStaged || post.status===mode || (mode==='seen'&&post.status==='shared')) delete next[post.id];
        else next[post.id]={id:post.id,status:mode,expected_status:post.status,expected_updated_at:post.updated_at};
      }
      return next;
    });
  };
  const save = async () => {
    if(lock.current||!changed||conflict)return;
    lock.current=true;setSaving(true);
    requestId.current ||= crypto.randomUUID();
    try {
      await apiClient.post('/ambassadors/staff/activity-grid',{week,request_id:requestId.current,changes:Object.values(draft).sort((a,b)=>a.id.localeCompare(b.id))});
      toast({title:msg('FE_AMBASSADOR_GRID_SAVED','Activity updated')});reload();
    } catch(failure:any) {
      if(failure.status===409)setConflict(true);
      setError(failure.message);
    } finally {lock.current=false;setSaving(false);}
  };
  const days=dates(week).filter((day,i)=>i<6||people.some(person=>person.posts.some(post=>post.day===day)));
  const visible=people.filter(person=>[person.full_name,person.nickname,person.phone,person.whatsapp_phone].join(' ').toLowerCase().includes(query.toLowerCase()));
  const postCount=people.reduce((count,person)=>count+person.posts.length,0);
  return <section className="space-y-4">
    <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold"><CalendarDays className="h-4 w-4 text-primary"/>{msg('FE_AMBASSADOR_GRID_TITLE','Weekly activity')}</h2>
        <input aria-label={msg('FE_AMBASSADOR_GRID_WEEK','Activity week')} type="date" value={week} disabled={saving||!!changed} onChange={event=>{if(event.target.value)setWeek(monday(event.target.value));}} className="rounded-xl border border-border bg-background px-3 py-2 text-xs"/>
      </div>
      <p className="text-xs text-muted-foreground">{msg('FE_AMBASSADOR_GRID_HELP','Use the phone or WhatsApp to match names. Click a day, then save. Seen = received; Shared = verified post (counts toward sharing).')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1"><Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground"/><input aria-label={msg('FE_AMBASSADOR_GRID_FIND','Find ambassador')} value={query} onChange={event=>setQuery(event.target.value)} placeholder={msg('FE_AMBASSADOR_GRID_SEARCH','Name or phone')} className="w-full rounded-xl border border-border bg-background py-2 pl-9 pr-3 text-xs"/></label>
        <select aria-label={msg('FE_AMBASSADOR_GRID_RECORD','Record activity as')} disabled={saving} value={mode} onChange={event=>setMode(event.target.value as Status)} className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold">
          {(['seen','shared','pending'] as const).map(status=><option key={status} value={status}>{msg(`FE_ADMIN_AMBASSADOR_STATUS_${status.toUpperCase()}`,status[0].toUpperCase()+status.slice(1))}</option>)}
        </select>
      </div>
    </div>
    {error&&<div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs"><p>{error}</p><button type="button" onClick={reload} disabled={saving} className="mt-2 inline-flex items-center gap-1 font-bold underline"><RefreshCw className="h-3 w-3"/>{msg('FE_AMBASSADOR_GRID_RELOAD','Reload week')}</button></div>}
    {loading?<p role="status" className="flex items-center justify-center gap-2 p-8 text-sm"><Loader2 className="h-4 w-4 animate-spin"/>{msg('FE_AMBASSADOR_GRID_LOADING','Loading activity…')}</p>:<>
      {!postCount&&<p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{msg('FE_AMBASSADOR_GRID_EMPTY','No promotional posts were assigned this week. Choose an earlier week to backfill.')}</p>}
      <div className="max-w-full overflow-auto rounded-2xl border border-border bg-card">
        <table className="w-full border-collapse text-xs"><thead><tr className="bg-secondary/50">
          <th className="sticky left-0 z-10 min-w-40 bg-secondary p-3 text-left font-bold">{msg('FE_AMBASSADOR_GRID_PERSON','Ambassador')}</th>
          {days.map(day=><th key={day} className="min-w-[78px] p-2 text-center"><span className="block font-bold">{new Date(day+'T12:00:00Z').toLocaleDateString('en-NG',{weekday:'short'})}</span><span className="font-normal text-muted-foreground">{day.slice(8)}/{day.slice(5,7)}</span></th>)}
        </tr></thead><tbody>{visible.map(person=>{
          const phone=person.whatsapp_phone||person.phone;
          const canChat=/^[1-9]\d{7,14}$/.test(normalizeWhatsAppNumber(phone));
          return <tr key={person.profile_id} className="border-t border-border/60">
            <th className="sticky left-0 z-10 max-w-48 bg-card p-3 text-left font-normal"><span className="block text-xs font-bold break-words">{person.full_name||person.nickname}</span>{person.nickname&&<span className="block text-[10px] text-muted-foreground">{person.nickname}</span>}<span className="mt-1 block text-[10px] tabular-nums text-muted-foreground">{phone||msg('FE_AMBASSADOR_GRID_NO_PHONE','No phone')}</span>{canChat&&<a aria-label={`Open WhatsApp for ${person.full_name||person.nickname}`} href={buildWhatsAppShareUrl('',phone)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-primary"><MessageCircle className="h-3 w-3"/>WhatsApp</a>}</th>
            {days.map(day=>{
              const posts=person.posts.filter(post=>post.day===day);
              const statuses=posts.map(post=>draft[post.id]?.status||post.status);
              const shared=statuses.filter(status=>status==='shared').length,seen=statuses.filter(status=>status!=='pending').length;
              const dirty=posts.some(post=>draft[post.id]);
              return <td key={day} className="p-1.5 text-center">{posts.length?<button type="button" aria-label={`${person.full_name||person.nickname} ${day}`} aria-pressed={dirty} title={posts.map(post=>post.caption).join('\n')} disabled={saving||conflict||day>watCalendarDay()} onClick={()=>stage(posts)} className={`min-h-14 w-full rounded-xl border p-1.5 transition disabled:opacity-40 ${dirty?'border-primary ring-1 ring-primary':shared===posts.length?'border-success/30 bg-success/10':seen?'border-accent/40 bg-accent/10':'border-border bg-muted/40'}`}><span className="flex items-center justify-center gap-1 font-bold">{dirty&&<Check className="h-3 w-3"/>}{msg('FE_AMBASSADOR_GRID_SEEN','{count}/{total} seen',{count:seen,total:posts.length})}</span><span className="block whitespace-nowrap text-[9px] text-muted-foreground">{msg('FE_AMBASSADOR_GRID_SHARED','{count} shared',{count:shared})}</span></button>:<span className="text-muted-foreground/50">—</span>}</td>;
            })}
          </tr>;
        })}</tbody></table>
      </div>
    </>}
    <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur-sm">
      <span className="text-xs text-muted-foreground">{msg('FE_AMBASSADOR_GRID_UNSAVED','{count} unsaved updates',{count:changed})}</span>
      <div className="flex gap-2">{changed>0&&<button type="button" disabled={saving} onClick={()=>{setDraft({});requestId.current=null;}} className="rounded-xl border border-border px-3 py-2 text-xs font-bold">{msg('FE_AMBASSADOR_GRID_DISCARD','Discard')}</button>}<button type="button" disabled={!changed||saving||conflict} onClick={()=>void save()} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50">{saving?<Loader2 className="h-3.5 w-3.5 animate-spin"/>:<Save className="h-3.5 w-3.5"/>}{msg('FE_AMBASSADOR_GRID_SAVE','Save updates')}</button></div>
    </div>
  </section>;
}

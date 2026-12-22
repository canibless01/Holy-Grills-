import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarHeart, MessageCircle, RefreshCw } from 'lucide-react';
import { apiClient } from '@/lib/apiClient';
import { msg } from '@/lib/messages';
import { watCalendarDay } from '@/lib/watCalendar';
import { buildWhatsAppShareUrl } from '@/lib/whatsappShare';
import { normalizeWhatsAppNumber } from '@/lib/valueText';
import BirthdayPeople from './BirthdayPeople';
import { Modal } from './AdminShared';

type Settings = { advance_template: string; birthday_template: string; birthday_reminders_enabled: boolean; birthday_reminder_time: string; promo_reminders_enabled: boolean; promo_reminder_time: string; promo_reminder_days: number[] };
const personalize = (template: string, person: any, campus: string) => template.replace(/\{(name|nickname|birthday|campus)\}/g, (_, key) => ({ name: person.name, nickname: person.name?.split(' ')[0], birthday: person.birthday, campus })[key] || '');

export default function BirthdayOutreach() {
  const [params, setParams] = useSearchParams();
  const day = params.get('day') || '';
  const [month, setMonth] = useState(() => (day || watCalendarDay()).slice(0, 7));
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<any>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [text, setText] = useState('');
  const [example, setExample] = useState('advance');
  useEffect(() => {
    let active = true; setData(null); setError(''); setSaved(false);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) { setError(msg('FE_COMMUNITY_CHOOSE_MONTH', 'Choose a birthday month.')); return; }
    apiClient.get('/engagement/birthday-outreach', { month, offset, ...(day ? { day } : {}) }).then(value => {
      if (active) { setData(value); setDraft(value.settings); }
    }).catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [month, day, offset, retry]);
  const save = async () => {
    if (busy || !data || !draft) return;
    setBusy(true); setError(''); setSaved(false);
    try {
      const value = await apiClient.put('/engagement/birthday-outreach', { settings: draft, expected_updated_at: data.updated_at });
      // PUT responds with today's roster; only adopt the saved settings receipt.
      setData(previous => ({ ...previous, settings: value.settings, updated_at: value.updated_at })); setDraft(value.settings); setSaved(true);
    } catch (failure: any) { setError(failure.message); }
    finally { setBusy(false); }
  };
  const openPreview = (person: any, kind: 'advance' | 'birthday') => {
    setPreview(person); setText(personalize(kind === 'advance' ? draft!.advance_template : draft!.birthday_template, person, data.campus_name));
  };
  const sample = data?.people?.[0] || { name: 'Friend', birthday: '05 Dec' };
  const weekdayLabels = [msg('FE_OUTREACH_MON', 'Mon'),msg('FE_OUTREACH_TUE', 'Tue'),msg('FE_OUTREACH_WED', 'Wed'),msg('FE_OUTREACH_THU', 'Thu'),msg('FE_OUTREACH_FRI', 'Fri'),msg('FE_OUTREACH_SAT', 'Sat'),msg('FE_OUTREACH_SUN', 'Sun')];
  return <div className="space-y-5">
    <header className="flex items-start justify-between gap-3"><div><div className="flex items-center gap-2"><CalendarHeart className="w-5 h-5 text-primary" /><h1 className="font-heading font-extrabold text-xl">{msg('FE_OUTREACH_TITLE', 'Birthday outreach')}</h1></div><p className="text-xs text-muted-foreground mt-2">{msg('FE_OUTREACH_INTRO', 'A little care before the day. A warm wish on the day.')}</p></div><button onClick={() => setRetry(n => n + 1)} aria-label={msg('FE_ADMIN_DASHBOARD_REFRESH', 'Refresh now')} className="rounded-full border p-2"><RefreshCw className="w-4 h-4" /></button></header>
    <div className="flex flex-wrap items-end gap-3"><label className="text-xs font-bold">{msg('FE_COMMUNITY_MONTH', 'Birthday month')}<input type="month" className="block mt-2 rounded-xl border border-border bg-card p-2.5 text-sm" value={month} onChange={event => { setMonth(event.target.value); setOffset(0); if (day) setParams(previous => { const next = new URLSearchParams(previous); next.delete('day'); return next; }); }} /></label>{day && <button className="rounded-full border px-4 py-2 text-xs font-bold" onClick={() => setParams(previous => { const next = new URLSearchParams(previous); next.delete('day'); return next; })}>{msg('FE_OUTREACH_ALL_MONTH', 'Show full month')}</button>}</div>
    {error && <div role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm">{error} <button className="underline text-primary" onClick={() => setRetry(n => n + 1)}>{msg('FE_LOOKUP_RETRY', 'Retry')}</button></div>}
    {!data && !error ? <p role="status">{msg('FE_OUTREACH_LOADING', 'Loading birthday outreach…')}</p> : data && draft && <>
      <section className="rounded-2xl border border-primary/20 bg-card p-4 sm:p-5 space-y-4"><div className="flex justify-between items-center gap-3"><h2 className="font-bold">{data.campus_name}</h2><span className="text-xs text-muted-foreground tabular-nums">{data.total} {msg('FE_OUTREACH_CELEBRANTS', 'celebrants')}</span></div>
        <BirthdayPeople people={data.people} onPreview={openPreview} />
        {!data.total && <p className="text-sm text-muted-foreground">{msg('FE_COMMUNITY_NO_BIRTHDAYS', 'No birthdays recorded for this month.')}</p>}
        {(data.total > 50 || offset > 0) && <div className="flex justify-end items-center gap-3 text-xs"><button disabled={!offset} onClick={() => setOffset(n => Math.max(0,n-50))} className="rounded-full border px-3 py-2 disabled:opacity-40">{msg('FE_COMMUNITY_PREVIOUS', 'Previous page')}</button><span>{offset + 1}–{Math.min(offset+50,data.total)}</span><button disabled={offset+50>=data.total} onClick={() => setOffset(n=>n+50)} className="rounded-full border px-3 py-2 disabled:opacity-40">{msg('FE_COMMUNITY_NEXT', 'Next page')}</button></div>}
      </section>
      <details className="rounded-2xl border border-border bg-card p-4 sm:p-5"><summary className="font-bold cursor-pointer">{msg('FE_OUTREACH_SETTINGS', 'Templates & reminders')}</summary><div className="mt-5 space-y-5">
        <p className="text-xs text-muted-foreground">{msg('FE_OUTREACH_TOKENS', 'Use {name}, {nickname}, {birthday} or {campus}. Saved templates repeat each month.')}</p>
        <label className="block text-xs font-bold">{msg('FE_OUTREACH_ADVANCE_TEMPLATE', 'Photo-request template')}<textarea aria-label={msg('FE_OUTREACH_ADVANCE_TEMPLATE', 'Photo-request template')} rows={4} maxLength={2000} value={draft.advance_template} disabled={busy} onChange={event => setDraft({ ...draft, advance_template: event.target.value })} className="block w-full mt-2 rounded-xl border border-border bg-background p-3 text-sm font-normal" /></label>
        <label className="block text-xs font-bold">{msg('FE_OUTREACH_BIRTHDAY_TEMPLATE', 'Birthday-wish template')}<textarea aria-label={msg('FE_OUTREACH_BIRTHDAY_TEMPLATE', 'Birthday-wish template')} rows={4} maxLength={2000} value={draft.birthday_template} disabled={busy} onChange={event => setDraft({ ...draft, birthday_template: event.target.value })} className="block w-full mt-2 rounded-xl border border-border bg-background p-3 text-sm font-normal" /></label>
        <div className="rounded-xl bg-primary/5 p-4 space-y-3"><label className="text-xs font-bold">{msg('FE_OUTREACH_PREVIEW_TEMPLATE', 'Preview template')}<select value={example} onChange={event=>setExample(event.target.value)} className="block mt-2 rounded-xl border p-2 text-sm"><option value="advance">{msg('FE_OUTREACH_PHOTO', 'Photo request')}</option><option value="birthday">{msg('FE_OUTREACH_WISH', 'Birthday wish')}</option></select></label><p className="text-sm whitespace-pre-wrap leading-relaxed">{personalize(example==='advance'?draft.advance_template:draft.birthday_template,sample,data.campus_name)}</p></div>
        <div className="grid sm:grid-cols-2 gap-4">{(['birthday','promo'] as const).map(kind=><div key={kind} className="rounded-xl border border-border p-4 space-y-3"><label className="flex gap-2 items-center text-xs font-bold"><input type="checkbox" disabled={busy} checked={draft[`${kind}_reminders_enabled`]} onChange={event=>setDraft({...draft,[`${kind}_reminders_enabled`]:event.target.checked})} />{kind==='birthday'?msg('FE_OUTREACH_BIRTHDAY_REMIND', 'Day-before birthday reminder'):msg('FE_OUTREACH_PROMO_REMIND', 'Ambassador content reminder')}</label><label className="block text-xs">{msg('FE_OUTREACH_TIME', 'Time (WAT)')}<input type="time" disabled={busy} value={draft[`${kind}_reminder_time`]} onChange={event=>setDraft({...draft,[`${kind}_reminder_time`]:event.target.value})} className="block mt-2 rounded-xl border bg-background p-2 text-sm" /></label></div>)}</div>
        <fieldset><legend className="text-xs font-bold mb-2">{msg('FE_OUTREACH_DAYS', 'Ambassador reminder days')}</legend><div className="flex flex-wrap gap-2">{weekdayLabels.map((label,index)=><label key={index} className="flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs"><input disabled={busy} type="checkbox" checked={draft.promo_reminder_days.includes(index)} onChange={event=>setDraft({...draft,promo_reminder_days:event.target.checked?[...draft.promo_reminder_days,index].sort():draft.promo_reminder_days.filter(day=>day!==index)})} />{label}</label>)}</div></fieldset>
        <p className="text-[11px] text-muted-foreground">{msg('FE_OUTREACH_REMINDER_NOTE', 'Staff reminders arrive in-app and by enabled push, once per day at your chosen time (WAT).')}</p>
        <button disabled={busy} onClick={save} className="rounded-full bg-primary text-white font-bold text-sm px-5 py-2.5 disabled:opacity-50">{busy?msg('FE_OUTREACH_SAVING', 'Saving…'):msg('FE_OUTREACH_SAVE', 'Save outreach settings')}</button>{saved && <p role="status" className="text-xs text-primary">{msg('FE_OUTREACH_SAVED', 'Outreach settings saved.')}</p>}
      </div></details>
    </>}
    {preview && <Modal open title={msg('FE_OUTREACH_MESSAGE', 'Personalise your message')} onClose={()=>setPreview(null)}><div className="space-y-4"><p className="text-sm font-bold">{preview.name} · {preview.birthday}</p><label className="text-xs font-bold block">{msg('FE_OUTREACH_MESSAGE_TEXT', 'Message')}<textarea aria-label={msg('FE_OUTREACH_MESSAGE_TEXT', 'Message')} rows={7} value={text} onChange={event=>setText(event.target.value)} className="block mt-2 w-full rounded-xl border p-3 text-sm font-normal" /></label>{/^[1-9]\d{7,14}$/.test(normalizeWhatsAppNumber(preview.phone))?<a href={buildWhatsAppShareUrl(text,preview.phone)} target="_blank" rel="noopener noreferrer" className="flex justify-center items-center gap-2 rounded-full bg-primary text-white px-4 py-3 font-bold text-sm"><MessageCircle className="w-4 h-4" />{msg('FE_OUTREACH_WHATSAPP', 'Open WhatsApp')}</a>:<p className="text-sm text-muted-foreground">{msg('FE_OUTREACH_NO_PHONE', 'No valid WhatsApp number is saved.')}</p>}<p className="text-xs text-muted-foreground">{msg('FE_OUTREACH_MANUAL_SEND', 'Review in WhatsApp and choose when to send.')}</p></div></Modal>}
  </div>;
}

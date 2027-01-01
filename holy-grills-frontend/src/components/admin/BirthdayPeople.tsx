import { Phone } from 'lucide-react';
import { msg } from '@/lib/messages';

export default function BirthdayPeople({ people, onPreview }: { people: any[]; onPreview?: (person: any, kind: 'advance' | 'birthday') => void }) {
  return <div className="grid sm:grid-cols-2 gap-3">{people.map(person => <article key={person.id} className="rounded-xl border border-border p-4 min-w-0">
    <div className="flex items-start justify-between gap-3"><h4 className="font-bold text-sm break-words">{person.name}</h4><span className="shrink-0 rounded-full bg-accent/30 px-2.5 py-1 text-xs font-bold">{person.birthday}</span></div>
    <p className="text-xs text-muted-foreground mt-2">{[person.faculty, person.department].filter(Boolean).join(' · ')}</p>
    {person.phone && <a className="flex items-center gap-1.5 text-xs font-bold text-primary mt-3" href={`tel:${person.phone}`}><Phone className="w-3.5 h-3.5" />{person.phone}</a>}
    {onPreview && <div className="flex flex-wrap gap-2 mt-4"><button onClick={() => onPreview(person, 'advance')} className="rounded-full bg-primary/10 text-primary px-3 py-2 text-xs font-bold">{msg('FE_OUTREACH_PHOTO', 'Photo request')}</button><button onClick={() => onPreview(person, 'birthday')} className="rounded-full border border-border px-3 py-2 text-xs font-bold">{msg('FE_OUTREACH_WISH', 'Birthday wish')}</button></div>}
  </article>)}</div>;
}

import ContactActions from '@/components/ContactActions';
import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor } from '@/seo/pageJsonLd';
import { Plus, HelpCircle, Search } from 'lucide-react';
import FAQ_LIST, { FAQ_CATEGORIES } from '@/content/faqs';

/** Head data for /faq, same object the pre-render writes (src/seo/routeMeta.ts). */
const META = metaForPath('/faq');

const CATS = FAQ_CATEGORIES;

const FAQS = FAQ_LIST;


// The nine that show first in the All view, in this order.
const NINE_DEFAULTS = [
  'What is Holy Grills?',
  'How does ordering work?',
  'Can I order with my friends?',
  'Can I customise my plate?',
  'Where do you deliver?',
  'How do Holy Points work?',
  'Do you do catering?',
  'Do I need an account?',
  'Can I cancel after paying?',
];

const CAT_ORDER = CATS.filter((c) => c !== 'All');

function buildList(category) {
  if (category === 'All') {
    const byQ = new Map(FAQS.map((f) => [f.q, f]));
    const nine = NINE_DEFAULTS.map((q) => byQ.get(q)).filter(Boolean);
    const nineSet = new Set(NINE_DEFAULTS);
    const rest = CAT_ORDER.flatMap((c) => FAQS.filter((f) => f.c === c && !nineSet.has(f.q)));
    return [...nine, ...rest];
  }
  return FAQS.filter((f) => f.c === category);
}

function Highlight({ text, query }) {
  if (!query) return <>{text}</>;
  const safe = query.trim();
  if (!safe) return <>{text}</>;
  const re = new RegExp(`(${safe.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig');
  const parts = text.split(re);
  const low = safe.toLowerCase();
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === low ? (
          <mark key={i} className="bg-primary/15 text-foreground rounded px-0.5">{part}</mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export default function FAQ() {
  const [open, setOpen] = useState(0);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');

  const list = useMemo(() => {
    const base = query ? FAQS : buildList(category);
    if (!query) return base;
    const q = query.toLowerCase();
    return base.filter((f) => (f.q + f.a).toLowerCase().includes(q));
  }, [category, query]);

  return (
    <div className="space-y-5 animate-fade-in max-w-3xl mx-auto">
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      {/* Header */}
      <div className="text-center pt-2">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-primary/5 text-primary text-[11px] font-extrabold uppercase tracking-wider rounded-full">
          <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" /> FAQ
        </span>
        <h1 className="font-heading font-extrabold text-3xl text-foreground mt-3">Ask Away</h1>
        <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto">
          Quick answers on food, orders and Holy Points.
        </p>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the FAQs..."
          className="w-full pl-11 pr-4 py-3 rounded-full bg-card border border-border text-sm focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20 transition-colors"
        />
      </div>

      {/* Category chips */}
      <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1 pb-1">
        {CATS.map((c) => {
          const isActive = (query ? false : category === c);
          return (
            <button
              key={c}
              onClick={() => { setCategory(c); setQuery(''); }}
              className={`shrink-0 px-3.5 py-2 rounded-full text-xs font-bold transition ${isActive ? 'bg-gradient-cta text-white' : 'bg-card border border-border text-foreground'}`}
            >
              {c}
            </button>
          );
        })}
      </div>

      {/* Questions */}
      <div className="space-y-2.5">
        {list.length === 0 && (
          <p className="text-center text-sm text-muted-foreground py-8">Nothing found. Ask us.</p>
        )}
        {list.map((f, i) => {
          const isOpen = open === i;
          return (
            <div key={f.q} className="rounded-2xl bg-card border border-border overflow-hidden">
              {/* The answer is ALWAYS in the document. Collapsing hides it with
                  the `hidden` attribute instead of unmounting it, so search
                  engines and assistive technology can read every answer without
                  triggering an interaction, while the accordion still behaves
                  like an accordion for sighted users. */}
              <h2 className="m-0">
                <button
                  id={`faq-q-${i}`}
                  onClick={() => setOpen(isOpen ? -1 : i)}
                  aria-expanded={isOpen}
                  aria-controls={`faq-a-${i}`}
                  className="w-full flex items-center justify-between p-4 text-left"
                >
                  <span className="font-bold text-sm text-foreground pr-3"><Highlight text={f.q} query={query} /></span>
                  <Plus className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-45' : ''}`} aria-hidden="true" />
                </button>
              </h2>
              <div
                id={`faq-a-${i}`}
                role="region"
                aria-labelledby={`faq-q-${i}`}
                hidden={!isOpen}
                className="px-4 pb-4 text-sm text-muted-foreground leading-relaxed"
              >
                <Highlight text={f.a} query={query} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Closing card */}
      <div className="rounded-3xl bg-gradient-dark p-6 text-center text-white shadow-card">
        <h3 className="font-heading font-extrabold text-lg mb-1">Still not seeing it?</h3>
        <p className="text-sm text-white/70 mb-4">Talk to us. We reply.</p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 text-sm">
          <ContactActions />
          <Link to="/menu" className="px-5 py-2.5 rounded-full bg-gradient-cta font-bold active:scale-95 transition">Order now →</Link>
        </div>
      </div>
    </div>
  );
}

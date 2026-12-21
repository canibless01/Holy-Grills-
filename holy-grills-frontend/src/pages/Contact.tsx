import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Mail, MapPin, MessageCircle } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PageHead } from '@/components/public/PublicUI';
import SocialLinks from '@/components/SocialLinks';
import { useContactDetails } from '@/lib/useContactDetails';
import { useCampus } from '@/lib/campusContext';
import { CONTACT_TOPICS, topicById, whatsAppWithText } from '@/lib/publicWhatsApp';

const META = metaForPath('/contact');
const TRAIL = trailFor(META.path);

/**
 * Contact.
 *
 * Every entry point carries its subject in the URL (`?topic=catering`), so the
 * page greets the visitor with the thing they tapped and the WhatsApp button
 * opens with that sentence already typed. Nobody meets an empty chat box.
 */
export default function Contact() {
  const [params, setParams] = useSearchParams();
  const contact = useContactDetails();
  const { campus, campusId, openGate } = useCampus();
  const topic = useMemo(() => topicById(params.get('topic')), [params]);
  const whatsappHref = whatsAppWithText(contact.whatsappUrl, topic.message);

  return (
    <section className="mx-auto max-w-xl space-y-5 py-6">
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <PageHead
        eyebrow="Contact"
        title={topic.title}
        lead={topic.lead}
        trail={TRAIL}
      />

      <div className="flex flex-wrap gap-2">
        {CONTACT_TOPICS.map((option) => {
          const active = option.id === topic.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => setParams(option.id === 'general' ? {} : { topic: option.id }, { replace: true })}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                active ? 'bg-foreground text-background' : 'border border-border bg-card text-foreground'
              }`}
            >
              {option.chip}
            </button>
          );
        })}
      </div>

      <div className="space-y-3 rounded-2xl border border-border bg-card p-5">
        {contact.loading ? (
          <p role="status" className="text-sm text-muted-foreground">Getting the number.</p>
        ) : whatsappHref ? (
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-cta px-5 py-3.5 text-sm font-bold text-white shadow-glow transition-transform active:scale-95"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {topic.cta}
          </a>
        ) : (
          <button
            type="button"
            onClick={() => openGate('find your campus support', 'blocking')}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-cta px-5 py-3.5 text-sm font-bold text-white shadow-glow"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" /> Choose your campus to chat
          </button>
        )}

        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          The message opens with your subject already written. Add the details and send.
        </p>

        {contact.email && (
          <a
            href={`mailto:${contact.email}?subject=${encodeURIComponent(topic.title)}`}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-border px-5 py-3 text-sm font-bold text-foreground"
          >
            <Mail className="h-4 w-4" aria-hidden="true" /> Email instead
          </a>
        )}

        {contact.error && (
          <p className="text-center text-xs text-muted-foreground">
            We could not load the contact details just now. Try again in a moment.
          </p>
        )}
      </div>

      {(campus?.name || contact.address) && (
        <div className="space-y-2 rounded-2xl border border-border bg-card p-5 text-sm">
          {campus?.name && <p className="font-bold text-foreground">{campus.name} campus</p>}
          {contact.address && (
            <p className="flex items-start gap-2 text-muted-foreground">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              {contact.address}
            </p>
          )}
        </div>
      )}

      {!campusId && (
        <p className="text-center text-xs text-muted-foreground">
          No campus picked yet?{' '}
          <button type="button" onClick={() => openGate('choose a campus', 'prompt')} className="font-bold text-primary">
            Pick one
          </button>
          {' '}so the team knows which kitchen you mean.
        </p>
      )}

      {Object.keys(contact.socialLinks || {}).length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">Elsewhere</p>
          <SocialLinks links={contact.socialLinks} />
        </div>
      )}
    </section>
  );
}

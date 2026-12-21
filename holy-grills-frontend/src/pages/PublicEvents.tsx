import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, QrCode, Ticket, Users, Wallet } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { ActionLink, Card, CTAStrip, Chip, ImageBand, PageHead, QandA, Section, Steps, Notice } from '@/components/public/PublicUI';
import { PUBLIC_IMAGES } from '@/config/publicImages';

const META = metaForPath('/explore/events');
const TRAIL = trailFor(META.path);

const ATTEND_STEPS = [
  'Find an event on the Events page and open it.',
  'Register — sign in, or check out as a guest at full price.',
  'Pick a ticket tier if the organiser has more than one.',
  'Pay with your wallet or card. Use HP for a discount if you have enough.',
  'Your ticket arrives with a QR code you can show at the door.',
  'Check in on the day. Events that carry HP credit it to your account.',
];

const TICKET_FACTS = [
  { icon: Ticket, title: 'Free or paid', body: 'Some events are free. Paid events sell ticket tiers set by the organiser.' },
  { icon: Wallet, title: 'HP knocks the price down', body: 'If you have enough HP, choose to use it on a paid ticket. You never have to.' },
  { icon: QrCode, title: 'One QR per ticket', body: 'Tickets come with a QR code and a downloadable copy. The door scans it once.' },
  { icon: Users, title: 'Group and table tickets', body: 'Organisers can sell group tickets, including split payment across the group.' },
];

const FAQ: [string, string][] = [
  ['Do I need an account to attend?', 'No. You can register as a guest, but guest checkout is always full price — no HP discount, no ticket history in an account.'],
  ['Can I pay for a ticket with Holy Points?', 'Yes, on paid events that enable it. You choose to use HP at registration; the HP comes off the ticket price. Free events need no payment at all.'],
  ['What if I do not have enough HP?', 'The HP option is refused and you can still register at full price. Nothing is deducted partially.'],
  ['Do events earn HP?', 'Events that carry an HP reward credit it when you check in — not when you register. That is also how attendance streaks work.'],
  ['Can I get a refund?', 'Paid tickets can be submitted for refund, and the organiser reviews it. The event page shows the terms that apply to that event.'],
  ['Can I attend an event at another campus?', 'Only events open to you are listed. What you see is scoped to your campus and to events that are published.'],
];

/**
 * PublicEvents — the events explainer.
 *
 * The working events page is `/events` (campus-scoped, backend-driven); this page
 * exists so a visitor — or a crawler — can understand what events are and how
 * they work before signing in: registering, ticket tiers, paying with HP, QR
 * admission, group tickets, refunds, and how attendance earns HP.
 *
 * Every claim here maps to something the backend actually does (`events.py`:
 * `price_hp`, guest full-price registration, ticket QR/PDF, check-in HP credit,
 * group split payment, refund review). No dates, prices or attendance numbers are
 * invented.
 */
export default function PublicEvents() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="Events"
          title="Events, without the guesswork."
          lead="Campus events, tickets and check-in in one place. Here is how it works before you sign up for anything."
          trail={TRAIL}
          actions={
            <>
              <ActionLink to="/events">See what&rsquo;s on <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></ActionLink>
              <ActionLink to="/businesses" variant="outline">Host an event with us</ActionLink>
            </>
          }
        />

        <ImageBand image={PUBLIC_IMAGES.event} ratio="h-44 sm:h-56">
          <Chip variant="glass"><CalendarDays className="h-3 w-3" aria-hidden="true" /> Live on the platform</Chip>
          <p className="mt-1.5 font-heading text-lg font-extrabold text-white sm:text-xl">Events you can actually get into.</p>
        </ImageBand>

        <Section eyebrow="How it works" title="From discovery to the door" sub="Six steps, no small print.">
          <Steps steps={ATTEND_STEPS} />
        </Section>

        <Section eyebrow="Tickets" title="What you should know before you register">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {TICKET_FACTS.map((fact) => (
              <Card key={fact.title} className="p-4">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <fact.icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-foreground">{fact.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{fact.body}</p>
              </Card>
            ))}
          </div>
        </Section>

        <Section eyebrow="Holy Points" title="Pay less for the same seat">
          <div className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-12 sm:items-center">
            <div className="sm:col-span-8">
              <p className="text-sm leading-relaxed text-foreground">
                On a paid event that enables it, your HP can come off the ticket price. You choose it at registration —
                it is never automatic — and if your balance is short, nothing is deducted and you can still pay full
                price.
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Checking in is what earns HP back. Registration alone does not.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to="/holy-points" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">How Holy Points work</Link>
                <Link to="/login" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">See your balance</Link>
              </div>
            </div>
            <div className="sm:col-span-4">
              <Notice>Your HP balance is the only place the exact numbers live. This page explains the mechanics, not the values.</Notice>
            </div>
          </div>
        </Section>

        <Section eyebrow="Organisers" title="Running something? We can carry the admin.">
          <div className="grid gap-2.5 sm:grid-cols-3">
            {[
              { title: 'Sell tickets', body: 'Free or paid, single or multiple tiers, with capacity limits.' },
              { title: 'Ask the right questions', body: 'Add registration questions the answers land against each attendee.' },
              { title: 'Check people in', body: 'Scan tickets at the door; attendance feeds the HP reward.' },
            ].map((item) => (
              <Card key={item.title} className="p-4">
                <p className="text-sm font-bold text-foreground">{item.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.body}</p>
              </Card>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Catering, hosting and sponsorship are agreed per event. Talk to us on the businesses page.
          </p>
        </Section>

        <Section eyebrow="Questions" title="The ones people actually ask" action={<Link to="/faq" className="text-xs font-bold text-primary">All FAQs</Link>}>
          <QandA items={FAQ} />
        </Section>

        <CTAStrip
          title="Something on this week?"
          body="Open the events page for what is live on your campus right now."
          primary={{ to: '/events', label: 'See events' }}
          secondary={{ to: '/businesses', label: 'Host with us' }}
        />
      </div>
    </>
  );
}

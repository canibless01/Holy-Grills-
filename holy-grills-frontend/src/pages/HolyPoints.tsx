import { Link } from 'react-router-dom';
import { CalendarDays, Flame, Gift, Star, TrendingUp, Utensils, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Card, Chip, CTAStrip, Notice, PageHead, QandA, Section } from '@/components/public/PublicUI';

const META = metaForPath('/holy-points');
const TRAIL = trailFor(META.path);

const EARN = [
  { icon: Flame, title: 'Order food', body: 'Ordering earns HP once the order is delivered. Pending first, then active.' },
  { icon: TrendingUp, title: 'Keep a streak', body: 'Order on consecutive days and the bonus grows with the streak.' },
  { icon: CalendarDays, title: 'Attend events', body: 'Check in at events that carry HP and it lands in your account.' },
  { icon: Star, title: 'Reviews and referrals', body: 'Leaving a review or bringing a friend can both earn.' },
];

const TIERS = ['Ember', 'Flame', 'Blaze', 'Holy'];

const FAQ: [string, string][] = [
  ['Do guest orders earn HP?', 'No. HP lives in an account, so a guest checkout earns nothing — create an account and future orders count.'],
  ['When does HP become spendable?', 'When the activity completes. For an order that means after delivery, so a cancelled order cannot leave you with points.'],
  ['Where do I see my balance?', 'In your dashboard while you are signed in. That is the only place with the live numbers.'],
  ['Can HP expire?', 'Programme rules apply, and they are shown in your account rather than copied here.'],
  ['Can I use HP on event tickets?', 'Yes, on paid events that enable it — you choose it at registration and it comes off the ticket price.'],
];

/**
 * Holy Points — the public explanation.
 *
 * No rates, no naira conversion, no tier thresholds: those are programme facts
 * that live in the backend and are shown inside the account. This page explains
 * what HP is for, how you earn it, and where to spend it.
 */
export default function HolyPoints() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-6">
        <PageHead
          eyebrow="Holy Points"
          title="Participation has its rewards."
          lead="Holy Points (HP) are how Holy Grills rewards people who keep showing up — orders, events, streaks, reviews and referrals."
          trail={TRAIL}
          actions={
            <>
              <Link to="/register" className="rounded-full bg-gradient-cta px-4 py-2.5 text-xs font-bold text-white shadow-glow">Create an account</Link>
              <Link to="/login" className="rounded-full border border-border px-4 py-2.5 text-xs font-bold text-foreground">See your balance</Link>
            </>
          }
        />

        <div className="relative overflow-hidden rounded-3xl bg-gradient-cta p-5 text-white shadow-card">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90">The idea</span>
          <p className="mt-1 max-w-2xl font-heading text-lg font-extrabold leading-snug">
            Most loyalty cards stop at the till. This one counts what you do around campus too.
          </p>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85">
            Spend HP on food and on event tickets. Your balance and the current rules are always in your account.
          </p>
        </div>

        <Section eyebrow="Earning" title="How you earn">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {EARN.map((item) => (
              <Card key={item.title} className="p-4">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <item.icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-foreground">{item.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.body}</p>
              </Card>
            ))}
          </div>
        </Section>

        <Section id="using-hp" eyebrow="Spending" title="What HP is for">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Card className="p-4">
              <Utensils className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Food and sides</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Rewards and eligible add-ons, redeemed inside the platform.</p>
            </Card>
            <Card className="p-4">
              <CalendarDays className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Event tickets</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Use HP to knock the price down on paid events that enable it.</p>
              <Link to="/explore/events" className="mt-2 inline-flex text-xs font-bold text-primary">How tickets work →</Link>
            </Card>
          </div>
          <div className="mt-2.5">
            <Notice>
              Active HP is spendable. Pending HP becomes active when the activity completes. Your account shows both.
            </Notice>
          </div>
        </Section>

        <Section id="tiers" eyebrow="Membership" title="Four tiers, one ladder">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {TIERS.map((tier, index) => (
              <Card key={tier} className="p-4">
                <span className="font-heading text-2xl font-extrabold leading-none text-primary/25 tabular-nums">{index + 1}</span>
                <p className="mt-1.5 text-sm font-bold text-foreground">{tier}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {['Every account starts here.', 'Participation adds up.', 'A regular part of campus.', 'The top of the ladder.'][index]}
                </p>
              </Card>
            ))}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            What moves you up, and what each tier unlocks, is managed in the platform — your dashboard shows where you
            stand.
          </p>
        </Section>

        <Section
          eyebrow="Also worth knowing"
          title="Where participation shows up"
          action={<Link to="/faq" className="text-xs font-bold text-primary">All FAQs</Link>}
        >
          <div className="grid gap-2.5 sm:grid-cols-3">
            <Link to="/leaderboard" className="rounded-2xl border border-border bg-card p-4">
              <TrendingUp className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Leaderboard</p>
              <p className="mt-0.5 text-xs text-muted-foreground">See who is showing up most.</p>
            </Link>
            <Link to="/rewards" className="rounded-2xl border border-border bg-card p-4">
              <Gift className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Rewards</p>
              <p className="mt-0.5 text-xs text-muted-foreground">What your balance can unlock.</p>
            </Link>
            <Link to="/events" className="rounded-2xl border border-border bg-card p-4">
              <Users className="mb-2 h-4 w-4 text-primary" aria-hidden="true" />
              <p className="text-sm font-bold text-foreground">Events</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Check in, earn, repeat.</p>
            </Link>
          </div>
        </Section>

        <Section eyebrow="Questions" title="Holy Points, answered">
          <QandA items={FAQ} />
        </Section>

        <CTAStrip
          title="Start earning."
          body="Create an account once, then order and show up — the balance follows you."
          primary={{ to: '/register', label: 'Create an account' }}
          secondary={{ to: '/login', label: 'Sign in' }}
        />
      </div>
    </>
  );
}

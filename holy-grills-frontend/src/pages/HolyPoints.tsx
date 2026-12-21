import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Flame, Gift, Lock, Star, TrendingUp, Users } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { Bed, CTAPanel, Chip, FeatureTile, PageHero, PullQuote, SectionHead } from '@/components/public/PublicUI';
import MascotStandee from '@/components/mascot/MascotStandee';

const META = metaForPath('/holy-points');
const TRAIL = trailFor(META.path);

const EARN = [
  { icon: Flame, title: 'Order food', body: 'Every plate counts. HP is earned on qualifying orders.' },
  { icon: TrendingUp, title: 'Keep a streak', body: 'Come back and keep the streak going. Your bonus grows.' },
  { icon: CalendarDays, title: 'Show up at events', body: 'Check in at events that support HP and earn for taking part.' },
  { icon: Star, title: 'Reviews and referrals', body: 'Review an order or bring a friend — both can earn HP.' },
];

const TIERS = [
  { name: 'Ember', note: 'Where every account begins.' },
  { name: 'Flame', note: 'Participation starts to add up.' },
  { name: 'Blaze', note: 'A regular part of campus life.' },
  { name: 'Holy', note: 'The top of the ladder.' },
];

const HP_FAQ: [string, string][] = [
  ['Do I need an account to earn HP?', 'Yes. Guest orders do not earn Holy Points — an account is what holds your balance, tiers and history.'],
  ['Where do I see my balance?', 'In your dashboard, and on the Holy Points page once you are signed in.'],
  ['Can my balance change?', 'Yes. Order status, cancellations and the programme rules can all move your balance, so the account is always the current figure.'],
  ['What happens to my HP if I stop ordering?', 'Programme expiry rules apply. They are shown in your account rather than quoted here, so they cannot contradict the live rules.'],
];

/**
 * Holy Points — the public explanation of the participation system.
 *
 * Deliberately free of numbers. Earning rates, redemption values, expiry and
 * tier thresholds are backend/approved-rule facts, so the page explains what the
 * system *is*, what participation looks like, and sends the reader to their own
 * account for the authoritative values. No invented multiplier, naira value or
 * membership benefit appears anywhere.
 */
export default function HolyPoints() {
  return (
    <>
      <SEO title={META.title} description={META.description} path={META.path} jsonLd={pageJsonLdFor(META.path)} />

      <div className="space-y-5 sm:space-y-7">
        <PageHero
          tone="image"
          image="/photos/hostel-feast.jpg"
          imagePosition="center"
          trail={TRAIL}
          eyebrow="Holy Points"
          title="Participation has"
          accent="its rewards."
          lead="Holy Points, also known as HP, are the participation and rewards points within the Holy Grills ecosystem — designed to make eligible interactions more rewarding and to keep students engaged with the community."
          actions={
            <>
              <Link to="/register" className="inline-flex items-center gap-1.5 rounded-full bg-gradient-cta px-5 py-3 text-sm font-bold text-white shadow-glow">
                Create an account
              </Link>
              <Link to="/login" className="inline-flex items-center gap-1.5 rounded-full border border-white/30 px-5 py-3 text-sm font-bold text-white">
                Sign in to your HP
              </Link>
            </>
          }
          footnotes="No rates, multipliers or naira values are quoted here. Your account always shows the live rules."
        />

        <Bed tone="cream">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7">
              <Chip><Gift className="h-3 w-3" aria-hidden="true" /> What HP is</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold leading-tight text-foreground sm:text-2xl">
                More than a restaurant loyalty card.
              </h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  Holy Points extend beyond conventional restaurant loyalty points by supporting a wider participation
                  ecosystem: what you order, how you show up and who you bring with you can all count.
                </p>
                <p>
                  The system is designed to make eligible interactions more rewarding and encourage students to remain
                  engaged with the community.
                </p>
              </div>
            </div>
            <div className="lg:col-span-5">
              <div className="relative overflow-hidden rounded-3xl bg-gradient-fire p-6 text-white shadow-card">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-white/75">Your balance lives here</p>
                <p className="mt-1 font-heading text-5xl font-extrabold leading-none tracking-tight">HP</p>
                <p className="mt-2 max-w-[16rem] text-xs leading-relaxed text-white/85">
                  Active HP is what you can spend. Pending HP becomes active once the activity that earned it is complete.
                </p>
                <Link to="/login" className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-xs font-bold text-foreground">
                  See your balance <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <MascotStandee mascot="cheering" className="pointer-events-none absolute -bottom-4 -right-3 w-24 sm:w-28" alt="" />
              </div>
            </div>
          </div>
        </Bed>

        <section aria-labelledby="earn-heading">
          <SectionHead
            eyebrow="Earning"
            title="How Holy Points are earned."
            lead="Not every activity is enabled all the time. The activities your account offers, and the values they earn, are the authoritative source — this page does not quote rates."
          />
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {EARN.map((item, index) => (
              <FeatureTile
                key={item.title}
                number={String(index + 1).padStart(2, '0')}
                title={item.title}
                body={item.body}
              />
            ))}
          </div>
        </section>

        <Bed tone="dark" id="using-hp">
          <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-7">
              <Chip tone="dark">Using HP</Chip>
              <h2 className="mt-3 font-heading text-xl font-extrabold text-white sm:text-2xl">What Holy Points are for.</h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-beige-soft/85">
                <p>
                  HP can be used for rewards and benefits made available inside the platform. Depending on the
                  approved programme rules, that can include food-related rewards, eligible sides and add-ons,
                  discounts, and participation benefits such as event tickets.
                </p>
                <p>
                  Active HP is what you can spend. Pending HP becomes active once the activity that earned it is
                  complete — for an order, that means after delivery.
                </p>
              </div>
              <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-white/15 bg-white/[0.06] px-4 py-3 text-xs leading-relaxed text-beige-soft/90">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#F2B84B]" aria-hidden="true" />
                <span>
                  Redemption options, conversion values and expiry follow the live programme rules. Your account
                  always shows the current figures, so nothing here can drift out of step with the backend.
                </span>
              </div>
            </div>
            <div className="lg:col-span-5">
              <PullQuote cite="How the programme is built" invert>
                The public page explains the system. Your account holds the numbers — one source, no contradictions.
              </PullQuote>
            </div>
          </div>
        </Bed>

        <Bed tone="gold" id="tiers">
          <SectionHead
            eyebrow="Membership"
            title="Tiers recognise participation."
            lead="The membership system recognises different levels of participation across the ecosystem. Progression, qualifying activity and the benefits attached to each tier are managed inside the platform."
          />
          <ol className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {TIERS.map((tier, index) => (
              <li key={tier.name} className="flex flex-col rounded-3xl border border-border bg-card/80 p-4 shadow-card backdrop-blur-sm">
                <span className="font-heading text-3xl font-extrabold leading-none text-primary/30 tabular-nums">{index + 1}</span>
                <span className="mt-2 font-heading text-base font-extrabold text-foreground">{tier.name}</span>
                <span className="mt-1 text-xs leading-relaxed text-muted-foreground">{tier.note}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Your dashboard shows where you are and what moves you forward. Tier thresholds are not published here
            because they are set by the live programme, not by this page.
          </p>
        </Bed>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FeatureTile icon={<TrendingUp className="h-5 w-5" aria-hidden="true" />} title="Leaderboard" body="Participation is visible: see who is showing up most this week, this month or all time." to="/leaderboard" action="See the standings" />
          <FeatureTile icon={<Gift className="h-5 w-5" aria-hidden="true" />} title="Rewards" body="The rewards available to your account, redeemable with HP." to="/rewards" action="Open rewards" />
          <FeatureTile icon={<Users className="h-5 w-5" aria-hidden="true" />} title="Events" body="Participating in events is one of the ways HP is earned." to="/events" action="Find an event" />
        </div>

        <Bed tone="cream" id="hp-faq">
          <SectionHead eyebrow="Common questions" title="Holy Points, answered." />
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            {HP_FAQ.map(([question, answer]) => (
              <div key={question} className="rounded-2xl border border-border bg-card p-4">
                <dt className="text-sm font-bold text-foreground">{question}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{answer}</dd>
              </div>
            ))}
          </dl>
          <Link to="/faq" className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-primary">
            All FAQs <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Bed>

        <CTAPanel
          title="Start earning."
          body="Create an account once, then order, show up and bring people with you — the balance follows you."
          primary={{ to: '/register', label: 'Create an account' }}
          secondary={{ to: '/login', label: 'Sign in' }}
          mascot={<MascotStandee mascot="thumbsup" className="w-24 sm:w-32" alt="Holy Grills mascot giving a thumbs up" />}
        />
      </div>
    </>
  );
}

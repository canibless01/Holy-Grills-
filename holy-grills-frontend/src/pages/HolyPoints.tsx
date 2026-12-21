import { Link } from 'react-router-dom';
import { CalendarDays, Flame, Gift, Star, TrendingUp, Users, Lock, ArrowRight } from 'lucide-react';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PublicActions, PublicCard, PublicPage, PublicSection } from '@/components/public/PublicPage';

const META = metaForPath('/holy-points');
const TRAIL = trailFor(META.path);

const EARN = [
  { icon: Flame, title: 'Order food', body: 'Every plate counts. HP is earned on qualifying orders.' },
  { icon: TrendingUp, title: 'Keep a streak', body: 'Come back and keep the streak going. Your bonus grows.' },
  { icon: CalendarDays, title: 'Show up at events', body: 'Check in at events that support HP and earn for taking part.' },
  { icon: Star, title: 'Reviews and referrals', body: 'Review an order or bring a friend — both can earn HP.' },
];

const TIERS = ['Ember', 'Flame', 'Blaze', 'Holy'];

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
      <PublicPage
        eyebrow="Holy Points"
        title="Participation has its rewards."
        trail={TRAIL}
        intro="Holy Points, also known as HP, are the participation and rewards points within the Holy Grills ecosystem."
      >
        <div className="max-w-3xl space-y-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
          <p>
            The system is designed to make eligible interactions more rewarding and encourage students to remain
            engaged with the community.
          </p>
          <p>
            Holy Points extend beyond conventional restaurant loyalty points by supporting a wider participation
            ecosystem: what you order, how you show up and who you bring with you can all count.
          </p>
        </div>

        <section aria-labelledby="earn-heading">
          <span className="hg-eyebrow">Earning</span>
          <h2 id="earn-heading" className="font-heading font-extrabold text-lg sm:text-xl text-foreground mt-0.5">
            How Holy Points are earned
          </h2>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {EARN.map((item) => (
              <div key={item.title} className="rounded-2xl bg-card border border-border p-4 shadow-card">
                <item.icon className="w-4 h-4 text-primary" aria-hidden="true" />
                <h3 className="font-heading font-extrabold text-sm text-foreground mt-1.5">{item.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Not every activity is enabled all the time. The activities your account offers, and the values they
            earn, are the authoritative source — this page does not quote rates.
          </p>
        </section>

        <PublicSection eyebrow="Using HP" title="What Holy Points are for" id="using-hp">
          <p>
            HP can be used for rewards and benefits made available inside the platform. Depending on the
            approved programme rules, that can include food-related rewards, eligible sides and add-ons,
            discounts, and participation benefits such as event tickets.
          </p>
          <p>
            Active HP is what you can spend. Pending HP becomes active once the activity that earned it is
            complete — for an order, that means after delivery.
          </p>
          <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-3.5 py-3 text-sm text-foreground">
            <Lock className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Redemption options, conversion values and expiry follow the live programme rules. Your account
              always shows the current figures, so nothing here can drift out of step with the backend.
            </span>
          </p>
        </PublicSection>

        <PublicSection eyebrow="Membership" title="Tiers recognise participation" id="tiers">
          <p>
            The membership system recognises different levels of participation across the ecosystem.
          </p>
          <ol className="flex flex-wrap gap-2">
            {TIERS.map((tier, index) => (
              <li key={tier} className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground">
                <span className="text-primary tabular-nums">{index + 1}</span>
                {tier}
              </li>
            ))}
          </ol>
          <p>
            Progression, qualifying activity and the benefits attached to each tier are managed inside the
            platform. Your dashboard shows where you are and what moves you forward.
          </p>
        </PublicSection>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <PublicCard title="Leaderboard" to="/leaderboard" action="See the standings" icon={<TrendingUp className="w-4 h-4 text-primary" aria-hidden="true" />}>
            Participation is visible: see who is showing up most this week, this month or all time.
          </PublicCard>
          <PublicCard title="Rewards" to="/rewards" action="Open rewards" icon={<Gift className="w-4 h-4 text-primary" aria-hidden="true" />}>
            The rewards available to your account, redeemable with HP.
          </PublicCard>
          <PublicCard title="Events" to="/events" action="Find an event" icon={<Users className="w-4 h-4 text-primary" aria-hidden="true" />}>
            Participating in events is one of the ways HP is earned.
          </PublicCard>
        </section>

        <PublicSection eyebrow="Common questions" title="Holy Points, answered" id="hp-faq">
          <dl className="space-y-3">
            {[
              ['Do I need an account to earn HP?', 'Yes. Guest orders do not earn Holy Points — an account is what holds your balance, tiers and history.'],
              ['Where do I see my balance?', 'In your dashboard, and on the Holy Points page once you are signed in.'],
              ['Can my balance change?', 'Yes. Order status, cancellations and the programme rules can all move your balance, so the account is always the current figure.'],
              ['What happens to my HP if I stop ordering?', 'Programme expiry rules apply. They are shown in your account rather than quoted here, so they cannot contradict the live rules.'],
            ].map(([question, answer]) => (
              <div key={question} className="rounded-2xl bg-card border border-border p-4">
                <dt className="font-bold text-sm text-foreground">{question}</dt>
                <dd className="mt-1 text-sm text-muted-foreground leading-relaxed">{answer}</dd>
              </div>
            ))}
          </dl>
          <Link to="/faq" className="inline-flex items-center gap-1 text-sm font-bold text-primary">
            All FAQs <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </PublicSection>

        <PublicActions
          primary={{ to: '/login', label: 'Sign in to your HP' }}
          secondary={{ to: '/register', label: 'Create an account' }}
        />
      </PublicPage>
    </>
  );
}

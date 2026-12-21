import { Link } from 'react-router-dom';
import SEO from '@/components/SEO';
import { metaForPath } from '@/seo/routeMeta';
import { pageJsonLdFor, trailFor } from '@/seo/pageJsonLd';
import { PublicActions, PublicPage, PublicSection } from '@/components/public/PublicPage';
import APP_CONFIG from '@/config/app.config';

const META = metaForPath('/about');
const TRAIL = trailFor(META.path);

/**
 * About Holy Grills.
 *
 * The company description page. Copy is fixed by the reconciliation brief, and
 * every date in it is a fact the company supplied (founding 7 January 2025,
 * online operations from 25 January 2026). The physical outlet's opening and
 * closing dates are deliberately absent — they have not been established, and
 * the brief forbids inventing them.
 *
 * Rendered inside the shared Layout: a signed-in customer reads this with the
 * tab bar intact, a visitor reads it with the public header.
 */
export default function About() {
  return (
    <>
      <SEO
        title={META.title}
        description={META.description}
        path={META.path}
        jsonLd={pageJsonLdFor(META.path)}
      />
      <PublicPage
        eyebrow="About Holy Grills"
        title="More Than Food. More Ways to Connect."
        trail={TRAIL}
        intro="Holy Grills is a student ecosystem built around campus participation."
      >
        <div className="max-w-3xl space-y-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
          <p>
            We connect students to the people, businesses, events, opportunities and experiences that make
            campus life more engaging and rewarding. Through food, shared experiences and digital
            infrastructure, we create more ways for students to discover what&rsquo;s happening around them,
            participate and build meaningful connections.
          </p>
          <p>
            We believe campus life should be more than attending lectures and returning to your hostel.
          </p>
          <p>
            There are people to meet, businesses to discover, events to experience, opportunities to explore
            and memories waiting to be made. Yet much of what happens around campus can go unnoticed because
            information and experiences are scattered across different communities and channels.
          </p>
          <p className="font-semibold text-foreground">Holy Grills exists to help bridge that gap.</p>
        </div>

        <PublicSection eyebrow="Where it started" title="A community before it was a kitchen" id="where-it-started">
          <p>
            Holy Grills began on 7 January 2025, with an idea and the decision to start building something
            around it.
          </p>
          <p>
            We began by creating a community, introducing the brand and bringing students together around the
            idea of sharing good food and experiences.
          </p>
          <p>
            Our first physical food operation was around the FUTA campus in Akure, Nigeria — around the
            Adebuji and Awosika hostel area with CMS behind, on the West Gate axis.
          </p>
          <p>
            We started with a simple setup and the determination to learn by doing. We experimented with
            different grilled meals, ingredients, recipes and ways of serving students. Every order taught us
            something about customer preferences, product quality, pricing and operations.
          </p>
          <p>It was our testing ground.</p>
          <p>
            But one thing became increasingly clear: the relationship we were building with students mattered
            just as much as the meals we served.
          </p>
        </PublicSection>

        <PublicSection eyebrow="January 25, 2026" title="Moving beyond the physical kitchen" id="online-transition">
          <p>
            On 25 January 2026, we transitioned into online operations.
          </p>
          <p>
            This allowed us to rethink how students could discover our menu, place orders and interact with the
            brand. We refined our products, improved our preparation processes and began developing a more
            flexible operating model.
          </p>
          <p>
            We also explored new products beyond our original grilled offerings. One of these was Loaded Spag,
            a signature spaghetti meal combining ingredients such as beef, hot dogs, plantain and vegetables.
          </p>
          <p>
            We wanted to build a business that could learn from its customers, test new ideas and improve
            without depending entirely on expensive physical expansion. That same thinking influenced our
            technology.
          </p>
        </PublicSection>

        <PublicSection eyebrow="Technology" title="Building the digital infrastructure" id="digital-infrastructure">
          <p>
            We recognised that the larger vision for Holy Grills required more than an online food menu.
          </p>
          <p>
            We needed a digital platform capable of supporting food ordering, customer relationships, rewards,
            events and other forms of campus participation. We therefore began building our own digital
            infrastructure, with the intention of supporting multiple university communities through a unified
            platform rather than creating a separate system for every campus.
          </p>
          <p>
            The platform brings together food discovery and ordering, customer accounts, Holy Points, community
            participation and event functionality.
          </p>
          <p>
            Our events functionality provides another way for students to discover and participate in
            experiences around them. Our marketplace has been developed as a future layer for connecting
            students with businesses and products beyond Holy Grills — it is not yet activated for customers.
          </p>
        </PublicSection>

        <PublicSection eyebrow="Participation" title="More ways to participate" id="more-ways">
          <p>
            We see food as a powerful starting point because people naturally come together around meals. But
            we don&rsquo;t believe the relationship should end after an order is delivered.
          </p>
          <ul className="space-y-2">
            <li>
              <strong className="text-foreground">Food.</strong> Discover and order meals, enjoy shared food
              experiences and engage with a growing menu.
            </li>
            <li>
              <strong className="text-foreground">Holy Points.</strong> Participate in the rewards ecosystem and
              earn value through eligible activities within the platform.
            </li>
            <li>
              <strong className="text-foreground">Events.</strong> Discover and participate in experiences,
              gatherings and activities happening around campus.
            </li>
            <li>
              <strong className="text-foreground">Businesses and marketplace.</strong> Access a growing network of
              businesses and offerings serving student communities as the marketplace becomes available.
            </li>
            <li>
              <strong className="text-foreground">Community.</strong> Build relationships, participate with
              friends and become part of a more connected student network.
            </li>
          </ul>
          <p>Each of these creates another reason to participate and another opportunity to connect.</p>
        </PublicSection>

        <PublicSection eyebrow="What we believe" title="The belief under the brand" id="beliefs">
          <p>
            Our work is guided by a simple belief: people should have more opportunities to connect with the
            communities around them.
          </p>
          <p>We believe that food can bring people together.</p>
          <p>We believe that participation creates belonging.</p>
          <p>
            We believe that students deserve easier ways to discover what is happening around them, and that
            businesses and organisers should have better ways to reach and engage student communities.
          </p>
          <p>
            We are not building simply to become another food outlet on campus. We are building an ecosystem in
            which food, participation, community and commerce can reinforce one another.
          </p>
        </PublicSection>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-3xl">
          <div className="rounded-2xl bg-card border border-border p-5 shadow-card">
            <span className="hg-eyebrow">Our mission</span>
            <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">{APP_CONFIG.brand.mission}</p>
          </div>
          <div className="rounded-2xl bg-card border border-border p-5 shadow-card">
            <span className="hg-eyebrow">Our vision</span>
            <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">{APP_CONFIG.brand.vision}</p>
          </div>
        </div>

        <PublicSection eyebrow="Where we're going" title="One campus at a time" id="where-next">
          <p>
            We started at FUTA in Akure, but our ambition extends beyond one university. We want to build a
            connected network across universities, creating more ways for students to discover opportunities,
            engage with businesses, participate in experiences and build relationships throughout their campus
            journeys.
          </p>
          <p>
            As we grow, food will remain an important part of our foundation. But the ecosystem will continue to
            create new ways for students and the communities around them to interact.
          </p>
          <p className="font-semibold text-foreground">
            Because ultimately, what we&rsquo;re building is about more than what&rsquo;s on the plate. It&rsquo;s
            about what can happen when people come together.
          </p>
          <p className="text-xs uppercase tracking-[0.14em] font-bold text-primary">{APP_CONFIG.tagline}</p>
        </PublicSection>

        <div className="max-w-3xl space-y-3">
          <PublicActions
            primary={{ to: '/menu', label: 'Order Food' }}
            secondary={{ to: '/our-ecosystem', label: 'Explore the ecosystem' }}
          />
          <p className="text-xs text-muted-foreground">
            Read more:{' '}
            <Link to="/our-story" className="font-bold text-primary">Our Story</Link> ·{' '}
            <Link to="/our-founder" className="font-bold text-primary">Our Founder</Link> ·{' '}
            <Link to="/news" className="font-bold text-primary">News &amp; Stories</Link> ·{' '}
            <Link to="/businesses" className="font-bold text-primary">For Businesses &amp; Partners</Link>
          </p>
        </div>
      </PublicPage>
    </>
  );
}

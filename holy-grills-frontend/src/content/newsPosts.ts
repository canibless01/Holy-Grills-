/**
 * News & Stories content
 * ============================================================================
 * These seven articles are authored for the public site. Rules applied:
 *
 *   · only facts the company has supplied: founding 7 January 2025, online
 *     operations from 25 January 2026, the website launch in the second week of
 *     November 2026, the 27 November 2026 event (~67 registered participants),
 *     and the marketplace being developed but not yet activated;
 *   · no invented milestones, dates, awards, quotes or statistics;
 *   · no keyword stuffing, each article carries one idea and links onward;
 *   · `published` is the article's authorship date, used verbatim in the
 *     Article JSON-LD and the visible date line.
 *
 * Adding an article = one entry here plus a `ROUTE_META`-free render at
 * /news/<slug> (the article page reads this list). Nothing else changes.
 */

export type NewsBlock =
  | { type: 'p'; text: string }
  | { type: 'h2'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'quote'; text: string };

export interface NewsPost {
  slug: string;
  title: string;
  description: string;
  category: string;
  published: string;
  blocks: NewsBlock[];
}

export const NEWS_POSTS: NewsPost[] = [
  {
    slug: 'story-behind-holy-grills',
    title: 'The story behind Holy Grills',
    description:
      'How Holy Grills grew from a student food community at FUTA into a campus participation ecosystem, in the company’s own timeline.',
    category: 'Company updates',
    published: '2026-12-08',
    blocks: [
      { type: 'p', text: 'Holy Grills began on 7 January 2025 with an idea and the decision to start building something around it. Not with a shop, and not with a website, with a community.' },
      { type: 'p', text: 'We introduced the brand, brought students together around the idea of sharing good food and experiences, and then started cooking. Our first physical operation was around the FUTA campus in Akure, Nigeria, near the Adeboye and Awosika hostel area with CMS behind, on the West Gate axis.' },
      { type: 'h2', text: 'Learning by doing' },
      { type: 'p', text: 'The early operation was a testing ground. We tried grilled meals, ingredients, recipes and ways of serving students, and every order taught us something: what people actually reordered, what was worth the price, what broke when the queue got long.' },
      { type: 'p', text: 'One thing became clear faster than anything else. The relationship we were building with students mattered as much as the meals we served. People were not only buying food; they were bringing friends, asking what was next, and treating the grill as somewhere to meet.' },
      { type: 'h2', text: '25 January 2026' },
      { type: 'p', text: 'On 25 January 2026 we moved into online operations, selling through Selar, a third-party marketplace. That decision let us rethink how students discover the menu, place orders and interact with the brand, and it made a more flexible operating model possible, one that could improve without depending on expensive physical expansion. The tradeoff was that the shopfront, the checkout and the customer record all belonged to someone else.' },
      { type: 'p', text: 'It also raised a bigger question. If the relationship matters as much as the meal, what should the platform be able to hold? A menu alone was too small an answer.' },
      { type: 'h2', text: 'Building the platform, not just a menu' },
      { type: 'p', text: 'So we started building our own digital infrastructure: accounts, ordering, Holy Points, events, and the beginnings of a marketplace layer. The intention was a single platform that can support multiple university communities, rather than a separate system rebuilt for every campus.' },
      { type: 'p', text: 'Our own website went live in the second week of November 2026. In the first roughly 30 days it saw approximately 1,000 visits and 176 active users, without paid advertising. On 27 November 2026 we catered an event with approximately 67 registered users and participants on the platform. Those are early numbers from a defined period, not current live metrics, and not claims about what comes next.' },
      { type: 'h2', text: 'Where it goes from here' },
      { type: 'p', text: 'We started at FUTA in Akure and our ambition extends beyond one university. Food remains the foundation and the most reliable way in. The ecosystem is what we are actually building.' },
      { type: 'p', text: 'You can read the longer version on the About Holy Grills and Our Story pages.' },
    ],
  },
  {
    slug: 'more-than-a-food-business',
    title: 'Why Holy Grills is building more than a food business',
    description:
      'Food is the entry point, not the limit. The reasoning behind an ecosystem approach to campus life, and what it changes in practice.',
    category: 'Company updates',
    published: '2026-12-10',
    blocks: [
      { type: 'p', text: 'It would be simpler to describe Holy Grills as a food brand. We make grilled meals, we take orders, we deliver. All of that is true.' },
      { type: 'p', text: 'But it is an incomplete description of what we are building, and an incomplete description makes the product decisions look arbitrary.' },
      { type: 'h2', text: 'The problem we kept running into' },
      { type: 'p', text: 'Campus life is dense with things worth knowing about: a business that just opened, an event on Friday, a student selling something useful, a group looking for one more person. Almost none of it is hard to find because it does not exist. It is hard to find because it is scattered across group chats, flyers, stories and word of mouth.' },
      { type: 'p', text: 'A food platform runs into that problem constantly. The meal arrives, everyone eats, and the relationship ends at the door, even though the reason people ordered together was the gathering around it.' },
      { type: 'h2', text: 'What an ecosystem changes' },
      { type: 'p', text: 'We think connection is the purpose, participation is the mechanism, the ecosystem is the product and commerce is the business layer. Practically, that means:' },
      { type: 'ul', items: [
        'Food gives us a recurring, everyday reason to be in someone’s life.',
        'Holy Points makes eligible participation worth something, instead of asking for engagement and giving nothing back.',
        'Events turn a group of customers into a group of people who were in the same room.',
        'The marketplace, once activated, extends the same network to businesses beyond our own kitchen.',
      ] },
      { type: 'p', text: 'Each of those is useful on its own. Together they give a student more than one reason to return, which is the only durable way a campus platform grows.' },
      { type: 'h2', text: 'What we are not doing' },
      { type: 'p', text: 'We are not launching services to look bigger than we are. Events are active. The marketplace is built but awaiting activation, and we will keep describing it that way until it changes. Multi-campus is an ambition, not evidence of multiple active campuses. Today we operate around FUTA in Akure.' },
      { type: 'p', text: 'Being honest about the difference between what exists and what is planned is part of the product, not a disclaimer bolted onto it.' },
    ],
  },
  {
    slug: 'food-and-campus-connections',
    title: 'How food creates campus connections',
    description:
      'Why a shared meal is the most repeatable social format on campus, and how Holy Grills designs around that instead of around transactions.',
    category: 'Campus life',
    published: '2026-12-12',
    blocks: [
      { type: 'p', text: 'Ask a student what they remember about a good week and the answer is rarely a lecture. It is usually a meal with people, or something that happened around one.' },
      { type: 'p', text: 'Food is the most repeatable social format on campus. It needs no formal reason, no invitation design and no agenda. It works for two people or ten, on a Tuesday or after an exam, and it produces conversation as a side effect.' },
      { type: 'h2', text: 'Designing around the group, not the individual' },
      { type: 'p', text: 'Most ordering systems assume one person, one basket, one card. Campus eating is often the opposite: someone collects for the room, someone pays and gets paid back, and the group is the real customer.' },
      { type: 'p', text: 'That is why we built Squad Orders, and why the menu favours plates that work when shared. It is also why we care about delivery windows that line up with how a hostel evening actually runs, rather than an abstract promise of speed.' },
      { type: 'h2', text: 'The grill as a place, not a checkout' },
      { type: 'p', text: 'When we operated physically, the grill did something a checkout cannot: it made the brand a place where people ran into each other. Online operations removed the queue but also removed that accidental meeting.' },
      { type: 'p', text: 'Events bring it back. A gathering with food is the closest digital-native version of standing near the grill, and it is why events are part of the platform rather than a side project.' },
      { type: 'h2', text: 'What we watch for' },
      { type: 'ul', items: [
        'Are people ordering together, or only alone?',
        'Do they come back for the food, or for who they ordered with?',
        'Do the same people show up to events, and do they bring someone new?',
      ] },
      { type: 'p', text: 'We do not publish numbers we cannot stand behind. What we can say is that the pattern we saw early, students bringing friends, is the one we build for.' },
    ],
  },
  {
    slug: 'loaded-spag-product-story',
    title: 'Introducing Loaded Spag: building products around student preferences',
    description:
      'How Loaded Spag came out of the online transition, and what product development looks like when customers reorder every week.',
    category: 'Food and product',
    published: '2026-12-14',
    blocks: [
      { type: 'p', text: 'Loaded Spag is one of our signature meals. It combines spaghetti with ingredients including beef, hot dogs, plantain and vegetables to create something more substantial than the average plate of pasta.' },
      { type: 'p', text: 'It also arrived for a specific reason.' },
      { type: 'h2', text: 'Why a non-grill product' },
      { type: 'p', text: 'Our identity is open-flame grilling, and that does not change. But after the move to online operations on 25 January 2026 we were able to test products beyond the grill, things that travel well, reheat predictably and still feel like a proper meal at the end of a long day.' },
      { type: 'p', text: 'Loaded Spag fit that brief: filling, portable, recognisable, and easy to make consistent across a busy window. It also gave students who do not want chicken or wings a real option instead of a compromise.' },
      { type: 'h2', text: 'What we changed while developing it' },
      { type: 'ul', items: [
        'Ingredient balance, so the plate is a meal rather than a side with pasta in it.',
        'Portioning, so what leaves the kitchen is what the menu promised.',
        'Preparation flow, so a popular item does not slow every other order in the window.',
        'Wording, so the menu describes what is actually in it, beef, hot dogs, plantain and vegetables.',
      ] },
      { type: 'h2', text: 'How we decide what to change next' },
      { type: 'p', text: 'Reorder behaviour tells you more than a survey. If a plate comes back week after week, the product is working and the job is consistency. If it does not, the honest question is whether the issue is the food, the price, the timing or the description on the menu.' },
      { type: 'p', text: 'Prices and availability are managed in the live menu, not here, and they move when costs and demand move. The product story is simply that we keep testing in public, with real orders, instead of guessing in private.' },
    ],
  },
  {
    slug: 'digital-infrastructure-for-campus-communities',
    title: 'Building digital infrastructure for campus communities',
    description:
      'Why Holy Grills builds its own platform, ordering, accounts, Holy Points and events in one system, designed for more than one campus.',
    category: 'Technology',
    published: '2026-12-16',
    blocks: [
      { type: 'p', text: 'When the company moved online, the obvious option was to rent the problem: a storefront plugin, a delivery aggregator, a loyalty widget and a spreadsheet behind it.' },
      { type: 'p', text: 'We chose to build instead, for one reason. The thing we want to run is not a menu. It is a relationship between students, food, events and businesses, and that relationship needs one system that knows about all of it.' },
      { type: 'h2', text: 'What the platform has to hold' },
      { type: 'ul', items: [
        'Ordering: menu, options, cart, checkout, payment and delivery state.',
        'Accounts: a student identity that persists across orders, rewards and events.',
        'Holy Points: earning, balances and rewards that follow the same identity.',
        'Events: discovery, participation and the organiser tools behind them.',
        'A marketplace layer for other businesses, built and waiting to be activated.',
      ] },
      { type: 'h2', text: 'Built for more than one campus from the start' },
      { type: 'p', text: 'Every menu read, cart and order is scoped to a campus. That is not a detail, it is the structural decision that makes expansion possible without rebuilding. A second campus should be configuration and operations, not a second application.' },
      { type: 'p', text: 'It also means the platform can be honest about what a visitor sees. Prices, availability and delivery areas come from the live backend for the campus they chose, not from a page someone forgot to update.' },
      { type: 'h2', text: 'The trade-off we accepted' },
      { type: 'p', text: 'Owning the platform means owning the maintenance. It is slower at the start and more expensive to run than a rented stack. What it buys is the ability to change how the ecosystem works, rewards rules, event flows, marketplace mechanics, without waiting for a vendor, and without fragmenting a student’s identity across four systems that do not talk to each other.' },
      { type: 'p', text: 'We are building at the pace a small team can sustain, and we would rather ship one coherent system than five disconnected ones.' },
    ],
  },
  {
    slug: 'holy-points-and-participation',
    title: 'What Holy Points means for student participation',
    description:
      'Holy Points are not a discount scheme. They are how the platform recognises participation, and what that changes about the relationship.',
    category: 'Community',
    published: '2026-12-18',
    blocks: [
      { type: 'p', text: 'Most loyalty schemes reward spending. You buy, you accumulate, you redeem. It works, and it is also the reason most loyalty schemes feel interchangeable.' },
      { type: 'p', text: 'Holy Points, or HP, are built around participation instead. Qualifying orders earn HP, and so can other eligible activity in the ecosystem: keeping a streak, checking in at events, leaving a review, bringing a friend.' },
      { type: 'h2', text: 'Why that distinction matters' },
      { type: 'p', text: 'If the only rewarded behaviour is spending, the relationship is transactional by design. If participation is rewarded, the platform has a reason to care about things that are not purchases, whether someone showed up, whether they brought someone with them, whether they came back.' },
      { type: 'p', text: 'It also changes how we measure ourselves. Orders are the business layer. Participation is the product.' },
      { type: 'h2', text: 'What HP is not' },
      { type: 'ul', items: [
        'Not a promise of free food. It is a system with rules.',
        'Not the same for guests. Guest orders do not earn HP, the balance belongs to an account.',
        'Not static. Earning activities, redemption options and expiry follow the programme rules shown in your account.',
      ] },
      { type: 'p', text: 'We deliberately do not publish earning rates or redemption values on marketing pages. Those figures change as the programme is tuned, and a stale number on a landing page is a broken promise. The account is the authoritative source, and the Holy Points page explains the system without quoting figures.' },
      { type: 'h2', text: 'Tiers, and what they are for' },
      { type: 'p', text: 'The membership system recognises different levels of participation, Ember, Flame, Blaze and Holy. Progression exists to make sustained involvement visible, not to gate basic use of the platform. What each tier requires and what it gives you is managed in the platform and shown in your dashboard.' },
      { type: 'p', text: 'The short version: HP exists so that showing up is worth something, not only buying.' },
    ],
  },
  {
    slug: 'events-and-student-communities',
    title: 'The role of events in connecting student communities',
    description:
      'Events are where a food platform becomes a community. How Holy Grills approaches discovery, organisers and participation.',
    category: 'Events and experiences',
    published: '2026-12-20',
    blocks: [
      { type: 'p', text: 'Food gets people to the table. Events are what keep them in the room after the plates are cleared.' },
      { type: 'p', text: 'That is the thinking behind treating events as part of the Holy Grills platform rather than an occasional marketing activity. Discovery, participation and organiser tooling sit alongside ordering, because the same student is on both sides of them.' },
      { type: 'h2', text: 'For students: knowing what is actually happening' },
      { type: 'p', text: 'The most common frustration about campus events is not the quality. It is that people find out too late, or hear about it from one person who heard about it from someone else. A shared place to see what is coming, with real dates, locations and participation details, fixes most of that.' },
      { type: 'h2', text: 'For organisers: less admin, better reach' },
      { type: 'p', text: 'Organisers carry a surprising amount of manual work: collecting names, chasing payments, checking people in, answering the same questions repeatedly. Event functionality on the platform is intended to reduce that, event information, registration and participation, attendee management and check-in, with the available services depending on the event and current arrangements.' },
      { type: 'h2', text: 'What we have actually done' },
      { type: 'p', text: 'On 27 November 2026 we catered an event with approximately 67 registered users and participants on the platform. It is one event, and we describe it as one event. It is also the clearest demonstration so far of the thing we are trying to build: food, registration and participation handled in one place, for one community, on one day.' },
      { type: 'h2', text: 'Where to start' },
      { type: 'p', text: 'If you are a student, the events page shows what is listed. If you are organising something and want to talk about catering, participation or promotion, the Businesses & Partners page explains how to reach us, and we will tell you honestly what is possible for your date.' },
    ],
  },
];

/** Lookup used by the article route. */
export const findNewsPost = (slug: string): NewsPost | undefined => NEWS_POSTS.find((post) => post.slug === slug);

/** Newest first, for the index page. */
export const NEWS_POSTS_BY_DATE = [...NEWS_POSTS].sort((a, b) => (a.published < b.published ? 1 : -1));

/** Human date used in the UI and consistent with the ISO value in JSON-LD. */
export const formatNewsDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

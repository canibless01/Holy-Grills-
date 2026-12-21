/**
 * Public navigation model (logged-out experience)
 * ============================================================================
 * ONE definition of what a visitor who is not signed in can reach, shared by
 * the public header, the Explore hub and the public footer. Keeping the three
 * surfaces on one model is what stops the header, the dropdown and the footer
 * from disagreeing about where a destination lives or whether it is live.
 *
 * Availability is a product fact, not decoration:
 *   available            — the feature works for customers today
 *   active               — the programme runs today, rules live in the account
 *   awaiting-activation  — built in the backend, NOT yet open to customers
 * Anything marked `awaiting-activation` must never be described as a live
 * service (see the reconciliation brief, Part 2 and Part 11).
 */

export type PublicAvailability = 'available' | 'active' | 'awaiting-activation';

export interface PublicDestination {
  /** Route in this app. Public pages live here; functional routes are unchanged. */
  to: string;
  label: string;
  /** One line a first-time visitor can act on. */
  blurb: string;
  availability: PublicAvailability;
  /** Short status word rendered next to the label. */
  status: string;
}

/** Header links beside the logo. Deliberately small — every platform function
 *  is introduced inside Explore instead of competing for header space. */
export const PUBLIC_HEADER_LINKS = [
  { to: '/about', label: 'About' },
  { to: '/faq', label: 'FAQs' },
];

/** The Explore disclosure: the five parts of the ecosystem, with availability. */
export const EXPLORE_DESTINATIONS: PublicDestination[] = [
  {
    to: '/food',
    label: 'Food & Ordering',
    blurb: 'The menu, the fire and how an order reaches you.',
    availability: 'available',
    status: 'Available',
  },
  {
    to: '/holy-points',
    label: 'Holy Points',
    blurb: 'The participation and rewards system behind every order.',
    availability: 'active',
    status: 'Active',
  },
  {
    to: '/events',
    label: 'Events',
    blurb: 'Discover what is happening around your campus.',
    availability: 'active',
    status: 'Active',
  },
  {
    to: '/explore/marketplace',
    label: 'Marketplace',
    blurb: 'A developing layer for campus businesses and products.',
    availability: 'awaiting-activation',
    status: 'Awaiting activation',
  },
  {
    to: '/explore#community',
    label: 'Community & participation',
    blurb: 'How students, organisers and businesses take part.',
    availability: 'active',
    status: 'Active',
  },
];

/** Public footer columns (brief §4.11). The Trust column carries the policies
 *  and the legal/company identity; "Holy Grills LTD" appears only there. */
export const PUBLIC_FOOTER_COLUMNS: { heading: string; links: { to: string; label: string }[] }[] = [
  {
    heading: 'Company',
    links: [
      { to: '/about', label: 'About Holy Grills' },
      { to: '/our-story', label: 'Our Story' },
      { to: '/our-founder', label: 'Our Founder' },
      { to: '/our-ecosystem', label: 'Our Ecosystem' },
      { to: '/news', label: 'News & Stories' },
    ],
  },
  {
    heading: 'Explore',
    links: [
      { to: '/food', label: 'Food & Ordering' },
      { to: '/holy-points', label: 'Holy Points' },
      { to: '/events', label: 'Events' },
      { to: '/explore/marketplace', label: 'Marketplace' },
      { to: '/businesses', label: 'For Businesses & Partners' },
    ],
  },
  {
    heading: 'Support',
    links: [
      { to: '/faq', label: 'FAQs' },
      { to: '/contact', label: 'Contact' },
      { to: '/track-orders', label: 'Track your order' },
      { to: '/terms', label: 'Terms & Privacy' },
    ],
  },
];

/** Status chip styling for the public surfaces. Kept beside the model so a new
 *  availability state cannot arrive without a way to render it. */
export const AVAILABILITY_TONE: Record<PublicAvailability, { chip: string; dot: string }> = {
  available: { chip: 'bg-success/15 text-success border-success/30', dot: 'bg-success' },
  active: { chip: 'bg-primary/10 text-primary border-primary/25', dot: 'bg-primary' },
  'awaiting-activation': { chip: 'bg-muted text-muted-foreground border-border', dot: 'bg-muted-foreground' },
};

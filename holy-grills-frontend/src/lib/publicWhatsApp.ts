/**
 * WhatsApp handoff for the public pages.
 *
 * A visitor who taps "Host an event with us" or "Plan a catering job" should not
 * land in an empty chat box. Every button that names a subject already knows the
 * subject, so it opens WhatsApp with that sentence typed for them and they only
 * add the details we cannot guess (date, headcount, business name).
 */

export type PublicTopic = 'catering' | 'event' | 'marketplace' | 'partnership' | 'general';

type TopicCopy = {
  id: PublicTopic;
  chip: string;
  title: string;
  lead: string;
  message: string;
  cta: string;
};

export const CONTACT_TOPICS: TopicCopy[] = [
  {
    id: 'catering',
    chip: 'Catering',
    title: 'Catering for your crowd.',
    lead: 'Tell us the date, the headcount and the setting. We will tell you what we can do.',
    message: 'Hello Holy Grills, I want to plan catering. Date, headcount and venue: ',
    cta: 'Send the details on WhatsApp',
  },
  {
    id: 'event',
    chip: 'Host an event',
    title: 'Host an event with us.',
    lead: 'A hall, a hostel, a birthday or a department night. Tell us what you have in mind.',
    message: 'Hello Holy Grills, I want to host an event with you. Here is the idea: ',
    cta: 'Talk about the event on WhatsApp',
  },
  {
    id: 'marketplace',
    chip: 'Sell with us',
    title: 'Sell to students where they already are.',
    lead: 'Tell us what your business sells and where it is, and we will tell you where it fits.',
    message: 'Hello Holy Grills, I want to sell on the marketplace. My business: ',
    cta: 'Tell us about the business',
  },
  {
    id: 'partnership',
    chip: 'Partnership',
    title: 'Let us work together.',
    lead: 'A sponsorship, a stall, a campaign or a long term deal. Tell us the shape of it.',
    message: 'Hello Holy Grills, I would like to talk about a partnership. Here is the idea: ',
    cta: 'Start the conversation',
  },
  {
    id: 'general',
    chip: 'Something else',
    title: 'Talk to us.',
    lead: 'Orders, Holy Points, an event or anything else. One message reaches the same team.',
    message: 'Hello Holy Grills, I have a question about ',
    cta: 'Message us on WhatsApp',
  },
];

export const topicById = (value?: string | null): TopicCopy =>
  CONTACT_TOPICS.find((topic) => topic.id === value) || CONTACT_TOPICS[CONTACT_TOPICS.length - 1];

/**
 * Replaces the prefill on a `wa.me` link. Any existing `?text=` is dropped rather
 * than stacked, because WhatsApp only reads the first one.
 */
export function whatsAppWithText(url: string, text: string): string {
  if (!url) return '';
  const base = url.split('?')[0];
  return `${base}?text=${encodeURIComponent(text)}`;
}

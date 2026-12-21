/**
 * Public photography manifest — ONE list of every image the public pages use.
 * ============================================================================
 * The owner uploads approved photography into `public/photos/`; the site reads
 * the paths from here, so swapping an image never means editing a page. Each
 * entry declares its own alt text (written for a screen reader, not a keyword),
 * and a missing file degrades to a brand gradient panel rather than a broken
 * image or a stock photo that does not belong to the brand.
 *
 * `public/photos/README.md` carries the crop sizes for whoever supplies them.
 */
export type PublicImage = { src: string; mobile?: string; alt: string };

export const PUBLIC_IMAGES = {
  hero: {
    src: '/photos/hero.jpg',
    mobile: '/photos/hero-mobile.jpg',
    alt: 'Holy Grills food on the grill',
  },
  food: { src: '/photos/food.jpg', alt: 'Holy Grills kitchen at work' },
  loadedSpag: { src: '/photos/loaded-spag.jpg', alt: 'A plate of Holy Grills Loaded Spag' },
  students: { src: '/photos/students.jpg', alt: 'Students sharing Holy Grills food on campus' },
  event: { src: '/photos/event.jpg', alt: 'Students at a Holy Grills campus event' },
  catering: { src: '/photos/catering.jpg', alt: 'A catered Holy Grills spread for a crowd' },
  marketplace: { src: '/photos/marketplace.jpg', alt: 'A campus business serving students' },
  founder: { src: '/photos/founder-portrait.jpg', alt: 'Portrait of the Founder and CEO of Holy Grills' },
  news: [
    { src: '/photos/news-1.jpg', alt: '' },
    { src: '/photos/news-2.jpg', alt: '' },
    { src: '/photos/news-3.jpg', alt: '' },
  ],
} as const satisfies Record<string, PublicImage | readonly PublicImage[]>;

export const newsImage = (index: number): PublicImage =>
  PUBLIC_IMAGES.news[index % PUBLIC_IMAGES.news.length];

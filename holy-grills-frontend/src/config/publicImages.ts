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
    // One full-bleed frame at every width. The phone gets the close-up on paper,
    // the wider screen gets the griddle shot, because the same crop cannot flatter
    // both a tall band and a wide one.
    src: '/photos/hero.jpg',
    mobile: '/photos/hero-mobile.jpg',
    alt: 'Grilled chicken at Holy Grills, fresh off the open flame',
  },
  food: { src: '/photos/food.jpg', alt: 'Chicken turning on the grill over coals' },
  loadedSpag: { src: '/photos/loaded-spag.jpg', alt: 'A pot of Holy Grills Loaded Spag with peppers and beef' },
  event: { src: '/photos/event.jpg', alt: 'A Holy Grills stand serving students on campus' },
  catering: { src: '/photos/catering.jpg', alt: 'A catered Holy Grills spread for a crowd' },
  marketplace: { src: '/photos/marketplace.jpg', alt: 'A campus business serving students' },
  founder: { src: '/photos/founder-portrait.jpg', alt: 'Blessing Oluwasegun, founder and CEO of Holy Grills' },
  firstLocation: {
    src: '/photos/first-location.jpg',
    alt: 'The first Holy Grills setup, a grill and table on a campus walkway at night',
  },
  categoryLoadedSpag: { src: '/photos/category-loaded-spag.jpg', alt: 'A pot of Holy Grills Loaded Spag' },
  categoryProtein: { src: '/photos/category-protein.jpg', alt: 'Grilled chicken on the Holy Grills grill' },
  categorySides: { src: '/photos/category-sides.jpg', alt: 'A portion of Holy Grills crinkle fries' },
  news: [
    { src: '/photos/news-1.jpg', alt: 'Holy Grills fries in paper wraps' },
    { src: '/photos/news-2.jpg', alt: 'The Holy Grills grill set up at night' },
    { src: '/photos/news-3.jpg', alt: 'Holy Grills packaging' },
  ],
} as const satisfies Record<string, PublicImage | readonly PublicImage[]>;

export const newsImage = (index: number): PublicImage =>
  PUBLIC_IMAGES.news[index % PUBLIC_IMAGES.news.length];

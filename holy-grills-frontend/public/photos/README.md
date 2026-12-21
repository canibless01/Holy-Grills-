# Public photography — drop the approved files here

The public pages read every photo from this folder through
`src/config/publicImages.ts`. Nothing else is hard-coded, so replacing a file with
the same name updates the page with no code change. Until a file exists the page
renders a brand gradient panel (never a placeholder photo, never a stock image).

| File | Used on | Crop / size | Notes |
| --- | --- | --- | --- |
| `hero.jpg` | Home hero (desktop + tablet) | 2000×1200 landscape, subject right-of-centre | Should be the same hero photo the signed-in app shows |
| `hero-mobile.jpg` | Home hero (≤640px) | 1080×1600 portrait | Same shot, portrait crop |
| `food.jpg` | Food page band, About "where it started" | 1600×900 | Grill / plating / kitchen in action |
| `loaded-spag.jpg` | Static menu card + Food signature | 1200×900 | The signature dish, clean plate shot |
| `students.jpg` | Home "why" band, Reviews backdrop | 1600×900 | Students eating together on campus |
| `event.jpg` | Events page band | 1600×900 | A crowd, a queue, a check-in desk |
| `catering.jpg` | Businesses / catering band | 1600×900 | Trays, platters, a catered spread |
| `marketplace.jpg` | Marketplace page band | 1600×900 | Campus business / product stall |
| `founder-portrait.jpg` | Our Founder | 1200×1500 portrait | Approved portrait only |
| `news-1.jpg`, `news-2.jpg`, `news-3.jpg` | News index / articles | 1200×800 | Editorial; reused across articles |

## Menu photography

The guest homepage menu rail is image led: one round card per menu category, using
that category's first dish photo. Those images are **not** stored in this folder.
They come from the menu catalogue, so upload a photo on each menu item in the admin
menu editor. A category with no photographed dish falls back to a brand gradient.

At minimum, photograph and upload one dish per category you want on the homepage
(Loaded packs, Grills, Sides and fries, Combinations, Drinks if you sell them).

Anything not listed above does not appear on the public site.

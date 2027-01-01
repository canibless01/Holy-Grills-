# Public site photography brief

Every image the public pages use is listed here. Drop each file into
`holy-grills-frontend/public/photos/` with the exact name below and it appears on
the next build. No code change is needed.

Until a file exists, the page shows the branded gradient panel with the flame
mark, so the layout never breaks and no foreign stock photo is ever used.

## Where this stands

The first batch has arrived and is in place: wings on the newspaper, chicken on
the coals, the pot of Loaded Spag, the campus stand, the portrait and three
general news frames, all resized to the crop each slot needs and stripped of
camera metadata.

Stand-ins, clearly labelled:

| Slot | State |
| --- | --- |
| `catering.jpg` | **Generated stand-in.** A documentary-style frame of trays and students queueing, made because no real catering photograph exists. Replace with a real job when one is photographed. |
| `marketplace.jpg` | **Generated stand-in.** A campus stall with a student vendor. Replace with a real business when one is photographed. |
| `hero.jpg` | **In place.** Wide frame for tablet and desktop. |
| `hero-mobile.jpg` | **In place.** Tall frame for phones, from the same grill session. |

Awaiting real photography, in priority order: a catered spread, a campus vendor,
Loaded Spag plated as a customer receives it, and a group of students eating
together.

Optional, only if you have them: Loaded Spag on a plate as a customer receives it
(the pot shot is real but small), a group of students eating together, and the
brand mark drawn as a vector.

## The one rule

These pages are the brand's front door, so every photo has to look like the food
you actually serve and the campus you actually serve it on. If a shot would need
a disclaimer, it is not the shot. No borrowed images, no other brand's packaging,
no faces you do not have permission to publish.

## Files

| File | Where it appears | Crop | What it should show |
| --- | --- | --- | --- |
| `hero.jpg` | Homepage hero, tablet and desktop (640px and up) | 1800 × 1013 (16:9) or wider | **In place.** Grilled chicken, close up. |
| `hero-mobile.jpg` | Homepage hero, phones (below 640px) | 1000 × 1250 (4:5) | **In place.** Grilled wings on the printed wrap. The phone frame is tall, so it takes a tall crop; the wide screen keeps the wide one. |

| `food.jpg` | Food page band, About page band | 2000 × 1125 (16:9) | The kitchen mid service: flame, hands, the grill loaded. Motion and heat are good. This is the band that says "real kitchen, real fire". |
| `loaded-spag.jpg` | Food page, signature plate block | 1600 × 1200 (4:3) | Loaded Spag as a customer receives it, on the brand's own plate or pack, with the sausage, egg and pepper visible. Not a stock pasta photo. |
| `event.jpg` | Events page band | 2000 × 1125 (16:9) | A campus event with Holy Grills food present: a crowd, a serving point, the brand visible but not staged. |
| `catering.jpg` | Businesses page band, catering card | 2000 × 1125 (16:9) | A catered spread for a crowd: trays, foil, a queue. Shows scale, not a single plate. The 67 guest event is the reference. |
| `marketplace.jpg` | Marketplace info page band | 2000 × 1125 (16:9) | A campus business serving students: a stall, a small shop, a vendor handover. Students, not stock market imagery. |
| `founder-portrait.jpg` | Founder page portrait slot | 1200 × 1500 (4:5), face in the upper third | **In place.** Blessing Oluwasegun. A second, more relaxed frame in the kitchen or on campus would be welcome later. |
| `category-loaded-spag.jpg`, `category-protein.jpg`, `category-sides.jpg` | Homepage category circles | 700 × 700 (1:1) | One square frame per category. Keep the subject centred: these are cropped to circles. |
| `first-location.jpg` | Our Story band | 1080 × 1350 (4:5) | The first setup, table and grill on the walkway in front of Adeboye at night. In place. |
| `news-1.jpg` | News cards, first image | 1600 × 900 (16:9) | A general use news image: food, campus or kitchen. It will be reused across articles without photography. |
| `news-2.jpg` | News cards, second image | 1600 × 900 (16:9) | A second general image, different scene from `news-1`. |
| `news-3.jpg` | News cards, third image | 1600 × 900 (16:9) | A third general image, different again. Three is enough. |
| `holy-grills-mark.png` | Optional brand mark, transparent PNG | 512 × 512 | The stick of meat on fire, the branded mark. Used only where a placeholder is essential, never as a watermark over photography. |

## What the backend supplies instead

These are not repo files. They come from the storefront content the kitchen
publishes:

- "How it is made" slider images (the homepage section).
- Menu item photos.
- Event banners and event cover images.
- Reviews and early supporter photos.
- Catering section images.

If one of those is missing, the section stays hidden rather than showing a gap,
so the homepage is never padded with filler.

## Format

- JPG, quality 80 or better, sRGB.
- Keep each file under 400 KB where possible. Phone photos straight off the
  camera are usually too large.
- Do not put the logo in the corner of the photograph. The page already carries
  the brand.

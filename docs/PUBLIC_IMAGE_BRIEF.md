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

Still missing, and visibly so:

| Slot | Why it matters | What to send |
| --- | --- | --- |
| `catering.jpg` | The Businesses page band and the catering card have no photograph, so they show the brand panel | A catered spread, trays, a queue, the scale of a real job. Landscape. |
| `marketplace.jpg` | The Marketplace page band has no photograph | A campus business, stall or vendor handover. Landscape. |
| A wide hero | The current hero is a macro of wings, which carries the headline but reads as texture | One wide scene, landscape, 16:9: the grill at night with students around it, dark at the bottom left. |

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
| `hero.jpg` | Homepage hero, desktop and tablet, full bleed behind the headline | 2400 × 1350 (16:9), safe area bottom left | **In place, from the wings photo.** Wanted: the grill at night, flame and smoke, students around it, darker toward the bottom left. |
| `hero-mobile.jpg` | Same hero on phones | 1080 × 1350 (4:5), safe area bottom | A tighter crop of the same scene. The subject should sit in the upper half, because the headline covers the bottom third. |
| `food.jpg` | Food page band, About page band | 2000 × 1125 (16:9) | The kitchen mid service: flame, hands, the grill loaded. Motion and heat are good. This is the band that says "real kitchen, real fire". |
| `loaded-spag.jpg` | Food page, signature plate block | 1600 × 1200 (4:3) | Loaded Spag as a customer receives it, on the brand's own plate or pack, with the sausage, egg and pepper visible. Not a stock pasta photo. |
| `event.jpg` | Events page band | 2000 × 1125 (16:9) | A campus event with Holy Grills food present: a crowd, a serving point, the brand visible but not staged. |
| `catering.jpg` | Businesses page band, catering card | 2000 × 1125 (16:9) | A catered spread for a crowd: trays, foil, a queue. Shows scale, not a single plate. The 67 guest event is the reference. |
| `marketplace.jpg` | Marketplace info page band | 2000 × 1125 (16:9) | A campus business serving students: a stall, a small shop, a vendor handover. Students, not stock market imagery. |
| `founder-portrait.jpg` | Founder page portrait slot | 1200 × 1500 (4:5), face in the upper third | **In place.** Blessing Oluwasegun. A second, more relaxed frame in the kitchen or on campus would be welcome later. |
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

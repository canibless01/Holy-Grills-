# Photos

This folder holds the approved photography for the public pages. Every image the
site reads is declared in `src/config/publicImages.ts`, so swapping a photo never
means editing a page.

The full list of files, crops and subject direction is in
[`docs/PUBLIC_IMAGE_BRIEF.md`](../../../docs/PUBLIC_IMAGE_BRIEF.md).

## What is in the folder

`hero.jpg`, `hero-mobile.jpg`, `food.jpg`, `loaded-spag.jpg`, `event.jpg`,
`founder-portrait.jpg` and `news-1..3.jpg` are in place, resized to the crop each
slot needs.

Still missing: `catering.jpg` and `marketplace.jpg`. Until they arrive those two
slots show the branded gradient panel with the flame mark, never a broken image.

Add a file with the exact name from the brief, rebuild, and it appears.

## Naming

```
hero.jpg            hero-mobile.jpg
food.jpg            loaded-spag.jpg
event.jpg           catering.jpg
marketplace.jpg     founder-portrait.jpg
news-1.jpg          news-2.jpg          news-3.jpg
```

Keep the names, do not add spaces or capitals. JPG, sRGB, under about 400 KB
each. No logo baked into the photo, the page already carries the brand.

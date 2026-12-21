# Photos

This folder holds the approved photography for the public pages. Every image the
site reads is declared in `src/config/publicImages.ts`, so swapping a photo never
means editing a page.

The full list of files, crops and subject direction is in
[`docs/PUBLIC_IMAGE_BRIEF.md`](../../../docs/PUBLIC_IMAGE_BRIEF.md).

## How it behaves right now

The folder is empty on purpose. No placeholder photography ships, because a
borrowed or invented image would misrepresent the food. While a file is missing,
the page shows the branded gradient panel with the flame mark instead of a broken
image, and the layout is unchanged.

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

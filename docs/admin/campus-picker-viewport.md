# Campus picker viewport fix — 5 December 2026

The admin campus menu was absolutely aligned to the trigger's right edge. In the
mobile header the trigger sits near the left, putting part of its fixed-width
menu outside the viewport. Rows also truncated long campus names.

Reuse the existing Radix popover with a body portal, start alignment and viewport
collision padding. Bound width and available height, scroll longer lists and wrap
full names. The compact closed-button label remains unchanged. Escape, outside
click and focus restoration use the existing popover behavior. Campus selection,
All Campuses persistence, request scope and ordinary-admin read-only behavior are
preserved; no API/database or permission changes.

Verification: typecheck, lint and the complete frontend production build passed.
Mocked-browser checks at 320x700, 393x852, 740x360 and 1280x900 verify menu bounds,
full-name wrapping, a 30-campus scrollable list, Escape/focus restoration, campus
selection/request scope and All Campuses. A 320px ordinary-admin case remains
read-only. No production mutation or real-device acceptance is implied.

# Map details pane (desktop) — short design

Approved by the user in chat on 2026-12-17 ("Build it"), after the proposal in the previous message.

## Why
On desktop the listing details float over the bottom-left of the map and hide a large part of it. The details also show
nothing about the place itself (photos, rooms, deposit), although all of that is already saved on the listing.

## What
- **Desktop only changes where details open.** They open in the left column, on top of the list, instead of over the map.
  Phone (bottom sheet) and tablet (under the selected card) keep their places.
- The list stays mounted underneath, so its scroll position and filters survive. It is `inert` while covered.
- Pane top bar: "‹ All listings" and the existing ‹ n of N › pager. Closing puts focus back on the card.
- **Photo header** (all layouts): the listing's own photos, one at a time with ‹ › buttons and a count. No swipe strip:
  on a phone the sheet owns sideways swipes (next/previous listing). A photo that fails to load says so. No photos: a
  line with a link to the Listings page.
- **At a glance:** each person's monthly share and move-in share (from `costOf`, the same numbers as the Costs page),
  then chips: beds, baths, furnishing, type, available from, minimum stay, utilities/internet included, move-in total.
  Anything not filled in is left out.
- **Inline status and star:** the same five-step track as the Listings page, plus Reject / Bring back.
- **"Street View ↗"** next to the existing Google Maps links: a plain Maps URL that opens Street View at the pin. No key.
- The long grey footnote folds into "About these numbers". List cards get a small thumbnail.

## Not doing (on purpose)
- No Google Places / Street View Static API (needs a billing account; Places photos may not be stored).
- No scraping of Google Images or listing sites beyond the existing one-page PropertyGuru preview.
- No Mapillary / Wikimedia photos yet: Mapillary needs a free token the user must register, and coverage near the
  listings is untested. Revisit once there is a token.
- No lightbox, no swipe gallery, no photo upload on the map page (Listings page already has it).

## Approaches considered
1. Swap the list for details in the left column (chosen): the map is never covered; reuses the phone/tablet details.
2. Third column (list | details | map): the map drops to about 400 px at 1250 px wide. Rejected for now.
3. Keep the floating card, make it smaller: still covers the map.

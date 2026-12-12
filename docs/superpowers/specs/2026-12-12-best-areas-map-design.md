# Best areas on the map (design)

## Intent

The group liked the coloured "where to look" map but found the panel and the "Walk to the station / Walk or Grab / lift" switch hard to understand. Make the heatmap a simple map layer you switch on, and explain a spot by tapping it.

## Goals

- A "Best areas" switch on the map: next to "Show every station" on desktop, with the filter chips on phones. Off by default.
- No walk/Grab choice. One rule: walk to a station when it is close, otherwise a Grab or a lift (the group said a lift to the station is an option).
- A small map key: quickest for everyone → slower.
- The five best spots as numbered markers on the map.
- Tap anywhere on the map while the layer is on: a small card for that spot with the trip to each counted workplace (for example "Menara CIMB 18 min: Grab 6 to Abdullah Hukum, LRT 10, walk 2"), saved listings within 1 km and food places nearby. The card says the street parts are estimates.
- The "Where to look" panel in the listing column goes away.

## Non-goals

- Rent, driving all the way, KTM/ERL: unchanged limits, still stated.
- Any change to how a spot is scored (lib/areas.ts keeps its rules; it just always allows the ride).

## Anti-goals

- Presenting estimates as measured times.
- Slowing the map when the layer is off (work it out only while it is on).

## Constraints

Same as the rest of the app: no paid APIs, nothing invented, estimates labelled, lightweight.

## Approaches

1. **Keep the panel, drop only the switch.** Smallest change, but the layer stays hidden in the list and nothing explains a spot on the map. Not picked.
2. **Map layer with numbered top spots and tap-anywhere card (picked).** The map is the main point of the app; this keeps everything there.
3. **A separate "Areas" page.** Moves it away from the listings it is meant to guide. Not picked.

## Decided

Approach 2, with the details under Goals.

## Left to the builder

The exact look of the switch, key, markers and card, following the app's existing styles; where the card sits on phones (a Leaflet popup is fine).

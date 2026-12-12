# Best areas on the map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn "Where to look" into a "Best areas" map layer: a switch, a key, five numbered top spots, and a card for any spot you tap.

**Architecture:** `src/lib/areas.ts` keeps the scoring and always allows a ride; the plan it returns gains `at(lat, lng)` so a tapped point can be scored. A new `src/map/BestAreas.tsx` holds the key and the card. `src/pages/MapPage.tsx` owns the switch, the overlay (existing `heatUrl`), the numbered markers and the tap. The old panel `src/map/WhereToLook.tsx` is deleted.

**Tech Stack:** React 19, TypeScript, react-leaflet 5, Tailwind v4, vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-best-areas-map-design.md`

## Global Constraints

- Off by default; the plan is worked out only while the layer is on.
- No walk/Grab choice: walk when the station is close, else a Grab or a lift (existing `lastMile` rules, `MIN_TRAIN` 5).
- Every card says the street parts are estimates; train times are the published timetable.
- No new dependencies.

## Review Focus

- Tapping where no spot reaches every workplace: the card says so instead of showing nothing (Task 1 test for `at` returning null; Task 2 card text).
- Tapping the map while placing a pin ("Tap the map where it is"): the pin is placed, no card opens (Task 2: map click ignored while `pick` is set).
- Choosing a listing while a card is open: the card and ring go away (Task 2: `setSel` clears the tap).
- No located workplace, or none counted: the switch still works and the key says why nothing is coloured (Task 2 key text from `plan.used` / `plan.left`).
- Phone: the key and switch must not hide behind the filter chips or the sheet (Task 2 Playwright check at 375×812).

---

### Task 1: Scoring always allows a ride, and can score any point

**Files:**
- Modify: `src/lib/areas.ts`
- Test: `src/lib/areas.test.ts`

**Interfaces:**
- Produces: `planAreas(input: In, tt?: Timetable): Plan` (the `{ ride }` option is removed); `Plan.at(lat: number, lng: number): Spot | null` (score for that exact point, same rules as the grid; null when some workplace cannot be reached).

- [ ] **Step 1:** Update tests: drop the `{ ride }` argument everywhere; delete "lets homes away from a station qualify only when a ride is allowed" and "does not drop a workplace just because walking…"; add `it('scores any point the same way as the grid')`: `const p = planAreas(st()); const s = p.spots[0]; expect(p.at(s.lat, s.lng)!.score).toBeCloseTo(s.score, 6)`; and `expect(p.at(2.95, 101.25)).toBeNull()` (Klang coast, far from any timetable station).
- [ ] **Step 2:** Run `npx vitest run src/lib/areas.test.ts`; expect failures (`at` missing, extra argument).
- [ ] **Step 3:** In `planAreas`, remove `o`, use `ride = true`; move the per-point scoring (mean, longest, score) into `at(lat, lng)` and use it in the grid loop; return it on the plan (also on the early return, where it gives null).
- [ ] **Step 4:** Run the file again; expect all pass.

### Task 2: The map layer

**Files:**
- Create: `src/map/BestAreas.tsx`
- Modify: `src/pages/MapPage.tsx`, `src/map/FilterChips.tsx`, `README.md`
- Delete: `src/map/WhereToLook.tsx`

**Interfaces:**
- Consumes: `planAreas`, `Plan`, `Spot`, `NEAR_M`, `listingsNear` from Task 1; `heatUrl` from `src/map/heat.ts`; `useSnapshot`, `around` from `src/lib/neighbourhood.ts`.
- Produces: `BestKey({ plan }: { plan: Plan })` (gradient "Quickest for everyone → Slower", "Tap the map for any spot", or why nothing is coloured); `BestCard({ spot, rank?, properties, stations, changeMin }: …)` (per counted workplace: name, minutes, steps in words via the existing `how()`; saved listings within 1 km; food within 500 m; the estimates line); `FilterChips` gains optional `extra?: React.ReactNode` rendered after its chips.

- [ ] **Step 1:** Move `how()` and the row copy from `WhereToLook.tsx` into `BestAreas.tsx` as `BestCard`, add `BestKey`; delete `WhereToLook.tsx`.
- [ ] **Step 2:** In `MapPage`: replace `whereOpen/ride/spot` with `best: boolean` and `tap: { lat: number; lng: number; spot: Spot | null; rank?: number } | null`; plan memo keyed on `best`; a `<Switch label="Best areas">` next to "Show every station" (desktop header and the list bottom on other layouts) and a "Best areas" chip via `FilterChips extra` on phones; `BestKey` top-right of the map on desktop and in `.mx-top` on other layouts.
- [ ] **Step 3:** Numbered markers for `plan.spots.slice(0, 5)` (divIcon, label 1–5, `aria-label="Best spot N"`); clicking one sets `tap` with its rank. A `useMapEvents` click (only when `best` and no `pick`) sets `tap` to `plan.at(...)`. Render `tap` as a standalone `<Popup position>` holding `BestCard` (or "No spot here reaches every workplace by train."), clearing `tap` on close; keep the 1 km dashed ring and labelled stations for `tap.spot`; `setSel` clears `tap`; turning the switch off clears `tap`.
- [ ] **Step 4:** README "Where to look" section renamed "Best areas" and rewritten for the switch, key, numbered spots and tap card; drop the walk/Grab text.
- [ ] **Step 5:** `npx tsc -b`, `npx vitest run`, `npm run build`, `npx oxlint src/map src/pages/MapPage.tsx src/lib/areas.ts`: all clean.
- [ ] **Step 6:** Playwright on a throwaway server (no access code, scratch data dir), desktop 1280×800 and phone 375×812: switch off → no overlay; on → overlay, key, 5 numbered markers; tap a marker and an empty-ish area → cards with workplace lines and "estimates"; tap far out → "No spot here…"; select a listing → card and ring gone; zero console errors. Stop the server by PID, delete scratch files.

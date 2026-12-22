# Serumah

Find a rental that works for everyone in the group: see each listing on a map, how far it is from each workplace, which trains reach it (with changes), and what it costs each person. Built for the Feb–Jul 2027 internship in Kuala Lumpur.

Data is kept in plain **CSV files** on the server, so the whole group sees the same thing and you can open the files in Excel.

## Run it on your computer

```powershell
npm install
npm run build
npm start          # http://localhost:3000
```

`npm start` reads `.env` (see below). While developing, run `npm run server` in one terminal and `npm run dev` in another, then open http://localhost:5173. If the server is not running, the app still works and keeps data in that browser only.

## Settings (`.env`)

| Name | What it does |
|---|---|
| `ACCESS_CODE` | The group's shared code, asked once per device. Required (6+ characters) in production. |
| `PORT` | Default 3000. |
| `DATA_DIR` | Where the CSV files go. Default `./data`. **Back this folder up.** |
| `TILE_CACHE_MB` | Most disk the saved map tiles may use (default 100). The oldest are deleted first, and they download again when needed. |
| `TILE_USER_AGENT` | Names your site to OpenStreetMap when the server fetches map tiles; they ask apps to identify themselves. Put your site name and a contact. |
| `TRUST_PROXY` | Set `1` behind the nginx/Caddy setups in `deploy/` so the wrong-code limit counts real visitors. The app then reads `X-Real-IP`, which those configs overwrite (and fill from `CF-Connecting-IP` behind Cloudflare). Leave it `0` if anything else can reach port 3000 directly, or the header could be faked. |

`.env` is private and git-ignored. `.env.example` shows the shape.

## Rush-hour drive times (optional)

By default drive times assume empty roads. If you set `TOMTOM_KEY` in `.env` (a free key from developer.tomtom.com, no card), the server asks TomTom's Routing API for the typical drive on an ordinary weekday: arriving by `TRAFFIC_ARRIVE` (default 08:00) and driving home at `TRAFFIC_LEAVE` (default 18:00). The app then shows the range, for example "15 to 29 min" (empty road to typical rush hour). These are predictions from past traffic, not live traffic.

The server keeps each answer for 30 days in `data/rush-cache.json`, so a reload, another phone or a restart does not ask again: a trip costs 2 requests a month (22 listings × 4 workplaces is 176 of the free plan's 20,000). Delete the file to ask afresh. **This breaks TomTom's terms** (clause 11.4 forbids keeping results on a server). It was chosen knowingly for a private, temporary tool, and TomTom could withdraw the key; to follow the terms, take the `rush.get` and `rush.set` calls out of `server/index.mjs`. Drive ranges and place searches are still not kept. Without a key, nothing changes. One deliberate exception: the PDF **Report** prints the rush-hour times that have arrived this visit (marked as TomTom's), because the group wanted them in the summary. A saved PDF is one more stored copy, so if TomTom's terms worry you, delete the `getRush` lines in `src/lib/report.ts`.

**Best areas by car.** With the same key, the Best areas layer on the Map has a Train | Car switch. Car asks TomTom's Reachable Range API how far you can drive from each workplace in 15, 30, 45 and 60 minutes, leaving at `TRAFFIC_LEAVE` (default 18:00) on a typical weekday, and colours where every counted workplace is within reach. That is 4 requests per workplace each time you open the Map and choose Car (not on Train, and not again when you switch back). Like the times above, nothing is stored. Times are the nearest 15-minute step, not exact minutes. TomTom's free plan counts requests per month: 2,500 for Reachable Range, so with 3 workplaces (12 requests a time) Car is good for roughly 200 uses a month; Routing has 20,000.

## Street photos (optional)

A listing with a pin and no photos of its own gets one street photo by itself, a little after you save it. Serumah asks for the photos near the pin and keeps the one that shows a building best: Mapillary's own quality score, how much of the middle of the picture is building, taken outdoors, and not from a train. When none is good enough it adds nothing. Your own photos always come first, and a street photo you remove is not looked up again unless you move the pin. It can still show the building next door, so check it.

In the listing form, **Find street photos** shows pictures that other people took near the listing's pin, up to 12. Close ones (about 50 m) come first, filled up from as far as 150 m when there are few; in each lot the ones facing the pin lead and 360° ones come last. Check each one: a picture can show the neighbour, or be a junk upload. Tap one to save it with the listing like any other photo. It needs the pin set and a free Mapillary token: register an application at https://www.mapillary.com/dashboard/developers and put the **Access Token** shown on that dashboard (not the Client Secret) in `.env` as `MAPILLARY_TOKEN`. If every listing says there are no photos, it is probably the Client Secret: that one is accepted but cannot see any pictures. The token stays on the server. Without it, the button only says so.

The pictures are CC BY-SA 4.0, and Mapillary's terms ask for a credit that links back to Mapillary. The automatic photo carries its credit on the picture, in the app and in the PDF report. Saving one by hand adds a line to the listing's notes instead (contributor, licence, link to that photo): keep it; the PDF report does not print that one. A share link shows a Mapillary credit under the photos. Mapillary's terms also ask for its logo; Serumah shows a text link instead. Coverage depends on who has driven or walked the street, so some places will have no photos, and a photo may be a few years old.

## Around here (the neighbourhood)

At the bottom of a listing's details, a closed "Around here" section summarises what is near it. Open it to see the nearest named food places, groceries, gyms, laundromats and mosques or suraus, with straight-line distances (not walking distances) and how many are within 500 m. The places come from OpenStreetMap (© OpenStreetMap contributors, ODbL), saved once in `src/data/neighbourhood.json` (about 470 KB, loaded only when you open a listing's details). Only places someone has mapped appear, so a short list can mean "not mapped yet", especially for gyms.

Refresh it with `python scripts/build-neighbourhood.py`. It sends about five small queries to the public Overpass service, one at a time with pauses, and stops if the service refuses it. Please do not run it often.

## Pages

- **Map**: every listing, workplace and station, with the Best areas layer. **Search an area** (the box above the map) finds a place by name without saving a listing: press Enter, pick one of up to five matches, and a pin and a card show the drive and train trip to each workplace, with the street routes on the map. Drag the pin to try the next street over. Nothing is saved; opening a listing or pressing Esc clears it. If a name finds nothing, it is retried without words like "condominium" or "serviced apartment", which often stop OpenStreetMap matching. A short "Getting started" checklist sits at the top of the list until the group has workplaces located, real names in, and one real listing saved (or until you press Hide, which this browser remembers). Pick a listing and its details open in the left column (on a computer), on top of the list, so the map stays clear; **‹ All listings** or Esc goes back. The top shows the listing's own photos (added on the Listings page, or filled in from a pasted PropertyGuru link), then what each of you pays a month and to move in, the room facts, the status track, and the commute to each workplace. **Street View** is a plain Google Maps link that opens at the pin; the app does not fetch or store any Google photos.
- **Listings**: one card per place, with its photos, the price each of you pays, one bar per workplace for the train trip door to door (the same estimate as Best areas), and a track you tap to move it along: Considering, Contacted, Viewed, Shortlisted, Chosen. Reject, report, share and delete are under ⋯. To add a place, paste what you have into the box at the top of the form: a whole listing page (open it, Ctrl+A, Ctrl+C), the agent's message, or a link. It fills in the name, rent, address, rooms, deposits, photos and more where the text has them, finds the pin, and never changes what you typed. Reading happens in your browser, and agents' names and numbers are not kept. A link alone can rarely be read, because the listing sites refuse programs; Serumah asks PropertyGuru once and does not try to get around a refusal. One place can hold several links (PropertyGuru, Mudah and so on). Photos can also be added from files or pasted one by one: right-click an image, choose Copy image, then press Ctrl+V in the form. Some sites do not let their photos show elsewhere; those are left out. **Deposits** you leave blank are estimated from the rent as 2 months' deposit, 1 month in advance and half a month for utilities, and marked as an estimate everywhere except on share links, which only show amounts you typed. That is a custom, not a law, so ask the agent. **Compare** puts two to four places side by side (starred and shortlisted ones first) and marks the best value in each row.
- **Workplaces** and **Housemates**: where each of you works, and who is coming. Housemates are grouped into those counting towards the split and those who are not; a dropdown sets each person's status.
- **Costs**: pick a place and see what it costs each of you first; the allowance, dates, utilities, split and train-change minutes are folded under **Assumptions**.

## Listing report

The **Report** button (under ⋯ on a listing card, and in the map details) saves one listing as a short PDF (A4, two pages) with charts: where the money goes per person, move-in costs against the allowance, getting to each workplace (a street map with the listing, a colour dot for each workplace, the car route to each and a badge on the three nearest stations, with a colour key under it and no labels on the map; then a card for each workplace with the drive and the train journey step by step, as on the Map), the nearest stations, and what is nearby, with the three nearest named places of each kind listed in full. The street map is made when you press the button: the same OpenStreetMap tiles the Map page shows (through the server's tile route, or straight from OpenStreetMap when the app runs without a server, so a handful of tiles count against the per-visitor tile limit) and the car route to each workplace from the public OSRM server, one request per workplace. The picture is stitched in your browser and kept only inside the PDF. There are no train lines on the map: the badges are the stations nearest the listing by straight-line distance, and the journeys are on the cards. If the tiles cannot be fetched the report draws a flat schematic map instead (real positions and scale, no streets or routes). The PDF has no script and no links to outside files, and the text can be selected and searched. It includes housemate names (who works where) but not your notes or the listing status. Car times are the typical rush-hour ones from TomTom when they have arrived, with the longest drive called out; otherwise the empty-road times.

## Sharing a listing

Press **Share a read-only link** (under ⋯ on a listing) to copy a link you can send to someone outside the group, such as a parent. The link opens a read-only page with the listing's own facts: photos, rent, rooms, deposits, facilities and a map. It never shows your notes, star, status, housemates, workplaces, commute times or cost split. It needs no access code, and search engines are told to ignore it.

The address is long and random, so it cannot be guessed. Press **Stop sharing** and the link stops working at once; sharing again makes a new address. Deleting the listing also turns its link off. Share links are kept in `shares.json` in the data folder, so back that file up with the others.

## Train times

The listing details show how long each train journey takes: time in the train, the average wait for the next train (half of the gap between trains), and a walking allowance for each change (Costs page, under Assumptions, default 5 minutes, because the timetable has no platform-to-platform walking times). The numbers come from Prasarana's official timetable on data.gov.my (CC BY 4.0), for a weekday around 07:30. They are not live, so delays are not included. Only LRT, MRT and Monorail are covered; KTM Komuter and ERL show the route without times.

The timetable is saved in `src/data/timetable.json`. Refresh it with `python scripts/build-timetable.py` (downloads an 80 KB zip, then prints which stations matched). The current feed says its service dates end on 31 Dec 2026, so refresh it when a newer one is published.

## Best areas

On the Map page, the "Best areas" switch (next to "Show every station"; a chip on phones) colours the map by how quickly each spot reaches everyone's workplaces, deep green being quickest. The five best spots, at least 2 km apart, get numbered markers. Tap a number, or anywhere on the map, for a card with the trip to each workplace in words, how many saved listings are within 1 km and how many food places are nearby; a 1 km ring and the stations used show on the map.

A spot reaches a workplace by the last mile to a station (on foot when it is close, otherwise a Grab or a lift), the timetable train journey (weekday around 7:30, waits and changes included), and the last mile from the exit station. It can also be a walk all the way when the workplace is close. The score is the average per person and the longest trip counted equally. A workplace with more counted housemates weighs more, and a workplace nobody counted is going to is left out.

Train times are the published timetable. Everything on the street is an estimate, because there is no street routing for every spot: the straight line plus 30%, walking at 80 m a minute (up to 15 min) or in a car at 25 km/h with 4 min to get going (up to 15 min). A Grab or a lift only counts when it goes with at least 5 minutes on the train, since otherwise it is just a Grab to work and rush-hour jams are not counted. The numbers are constants at the top of `src/lib/areas.ts`. Rent and driving are not part of it, and places served only by KTM or ERL are not used. The plan is worked out only while the switch is on, on a 500 m grid, in about a tenth of a second.

## What is saved where

`data/` holds `properties.csv`, `tenants.csv`, `workplaces.csv` and `meta.json` (costs settings, saved scenarios, cached drive times), plus `rush-cache.json` (TomTom rush-hour times, kept 30 days). Each save writes a new file and swaps it in, so a crash cannot leave a half-written file. Two people saving at once: the second save is refused, the app loads the other person's version and says so; the app also checks for changes every 15 seconds.

From the **⋯** menu you can download a JSON backup, restore one, or download any list as CSV.

## Put it online on a subdomain

You need a small server (any VPS) and a subdomain, for example `serumah.yourdomain.com`.

1. **DNS:** add an `A` record for `serumah` pointing to the server's IP address.
2. **Copy the project** to the server (`git clone`, or upload), then create `.env` from `.env.example` and choose a good `ACCESS_CODE`.
3. **Start it**, either:
   - Docker, using the image GitHub Actions publishes on every push to `main`: `docker compose pull && docker compose up -d` (on Linux first run `mkdir -p data && sudo chown 1000:1000 data`). Nothing is built on the server. To go back to an older build: `SERUMAH_TAG=<commit sha> docker compose up -d`. To build on the machine itself instead: `docker compose up -d --build`.
   - or Node 20.12+: `npm ci && npm run build`, then `deploy/serumah.service` (systemd) or `npm start`.
4. **HTTPS and the subdomain:** put a reverse proxy in front. `deploy/Caddyfile` is the shortest (automatic HTTPS). `deploy/nginx.conf` is the nginx version (add HTTPS with `certbot --nginx`). Replace `serumah.example.com` with your name.
5. Open the subdomain, enter the code, and your data is there. The first person to open an empty server uploads what is in their browser (or the sample data).

The app is served from the root of the subdomain, so no extra path settings are needed. Changing the app name later is only a text change (`index.html`, `src/App.tsx`, `package.json`) plus the logo files in `public/`.

### Resource limits

`docker-compose.yml` caps the container at half a CPU and 384 MB of memory, with a 10 MB × 3 log cap. Too much CPU work only makes requests slower. Memory is kept in check by the app itself: at most two requests that load or save the whole list run at once and the rest wait their turn, and the JavaScript heap is capped at 192 MB so Node works harder at cleaning up long before Docker would stop the container. The numbers and how they were measured are in the comments in `docker-compose.yml`.

## Moving your existing data

Data from the old version lives in that browser. Open the app where you used it before (for example `http://localhost:5173`, run with `npm run dev`), choose **⋯ → Download backup**, then open the new address, choose **⋯ → Restore from backup** and pick the file. It is saved for the whole group straight away.

## Good to know

- **Privacy:** addresses and coordinates are sent to free OpenStreetMap services (Nominatim for addresses, OSRM for routes) and map tiles are fetched from openstreetmap.org by your server, which keeps them in `data/tiles` so repeat views are fast and OpenStreetMap sees your server, not each visitor. Nothing else leaves your server. These services are best-effort and have fair-use limits, which is fine for a small group. One more case: if OpenStreetMap finds nothing for a typed Search an area, and `TOMTOM_KEY` is set, the text typed in that box (only that) is sent through your server to TomTom's Search API (2,500 free requests a month, capped here at 30 per 10 minutes). Its answer is shown and kept in memory only; it is not saved anywhere. Likewise, **Find street photos** sends the listing's coordinates, and the id of a photo you pick, to Mapillary through your server, when `MAPILLARY_TOKEN` is set.
- **Drive times** assume empty roads. Each listing links to Google Maps for rush-hour numbers.
- **Train routes** use station lines from Wikidata: they show which lines and where to change, never a journey time or fare. Rebuild the station list with `python scripts/build-stations.py` now and then (needs network).
- Protect the access code like a password: anyone who has it can read and edit everything.

## Commands

`npm run build` build · `npm start` run · `npm test` tests · `npm run lint` lint

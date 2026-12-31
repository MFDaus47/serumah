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

By default drive times assume empty roads. If you set `TOMTOM_KEY` in `.env` (a free key from developer.tomtom.com, no card), the server asks TomTom's Routing API for the typical drive on an ordinary weekday: arriving when that workplace starts and driving home when it ends (set on the **Workplaces** page; `TRAFFIC_ARRIVE`, default 08:00, and `TRAFFIC_LEAVE`, default 18:00, fill in where nobody has). The app then shows the range, for example "15 to 29 min" (empty road to typical rush hour). These are predictions from past traffic, not live traffic.

The server keeps each answer for 30 days in `data/rush-cache.json`, so a reload, another phone or a restart does not ask again: a trip costs 2 requests a month (22 listings × 4 workplaces is 176 of the free plan's 20,000). Delete the file to ask afresh. **This breaks TomTom's terms** (clause 11.4 forbids keeping results on a server). It was chosen knowingly for a private, temporary tool, and TomTom could withdraw the key; to follow the terms, take the `rush.get` and `rush.set` calls out of `server/index.mjs`. Drive ranges and place searches are still not kept. Without a key, nothing changes. One deliberate exception: the PDF **Report** prints the rush-hour times that have arrived this visit (marked as TomTom's), because the group wanted them in the summary. A saved PDF is one more stored copy, so if TomTom's terms worry you, unset `TOMTOM_KEY`: the report uses the same times as every other page, so there is no switch for it alone.

**Best areas by car.** With the same key, the Best areas layer on the Map counts everybody who drives. It asks TomTom's Reachable Range API how far you can drive from each workplace in 15, 30, 45 and 60 minutes, leaving when work ends on a typical weekday. That is 4 requests for each workplace somebody drives to, once per visit, when you first turn Best areas on. Like the times above, nothing is stored. Times are the nearest 15-minute step, not exact minutes. TomTom's free plan counts requests per month: 2,500 for Reachable Range, so with 3 workplaces (12 requests a visit) that is good for roughly 200 visits a month; Routing has 20,000.

## Street photos (optional)

A listing with a pin and no photos of its own gets one street photo by itself, a little after you save it. Serumah asks for the photos near the pin and keeps the one that shows a building best: Mapillary's own quality score, how much of the middle of the picture is building, taken outdoors, and not from a train. When none is good enough it adds nothing. Your own photos always come first, and a street photo you remove is not looked up again unless you move the pin. It can still show the building next door, so check it.

In the listing form, **Find street photos** shows pictures that other people took near the listing's pin, up to 12. Close ones (about 50 m) come first, filled up from as far as 150 m when there are few; in each lot the ones facing the pin lead and 360° ones come last. Check each one: a picture can show the neighbour, or be a junk upload. Tap one to save it with the listing like any other photo. It needs the pin set and a free Mapillary token: register an application at https://www.mapillary.com/dashboard/developers and put the **Access Token** shown on that dashboard (not the Client Secret) in `.env` as `MAPILLARY_TOKEN`. If every listing says there are no photos, it is probably the Client Secret: that one is accepted but cannot see any pictures. The token stays on the server. Without it, the button only says so.

The pictures are CC BY-SA 4.0, and Mapillary's terms ask for a credit that links back to Mapillary. The automatic photo carries its credit on the picture, in the app and in the PDF report. Saving one by hand adds a line to the listing's notes instead (contributor, licence, link to that photo): keep it; the PDF report does not print that one. A share link shows a Mapillary credit under the photos. Mapillary's terms also ask for its logo; Serumah shows a text link instead. Coverage depends on who has driven or walked the street, so some places will have no photos, and a photo may be a few years old.

## Around here (the neighbourhood)

At the bottom of a listing's details, a closed "Around here" section summarises what is near it. Open it to see the nearest named food places, groceries, gyms, laundromats and mosques or suraus, with straight-line distances (not walking distances) and how many are within 500 m. The places come from OpenStreetMap (© OpenStreetMap contributors, ODbL), saved once in `src/data/neighbourhood.json` (about 470 KB, loaded only when you open a listing's details). Only places someone has mapped appear, so a short list can mean "not mapped yet", especially for gyms.

Refresh it with `python scripts/build-neighbourhood.py`. It sends about five small queries to the public Overpass service, one at a time with pauses, and stops if the service refuses it. Please do not run it often.

## Pages

- **Map**: every listing, workplace and station, with the Best areas layer. **Search an area** (the box above the map) finds a place by name without saving a listing: press Enter, pick one of up to five matches, and a pin and a card show the drive and train trip to each workplace, with the street routes on the map. Drag the pin to try the next street over. Nothing is saved; opening a listing or pressing Esc clears it. If a name finds nothing, it is retried without words like "condominium" or "serviced apartment", which often stop OpenStreetMap matching. A short "Getting started" checklist sits at the top of the list until the group has workplaces located, real names in, and one real listing saved (or until you press Hide, which this browser remembers). Pick a listing and its details open in the left column (on a computer), on top of the list, so the map stays clear; **‹ All listings** or Esc goes back. The top shows the listing's own photos (added on the Listings page, or filled in from a pasted PropertyGuru link), then what each of you pays a month and to move in, the room facts, the status track, and the commute to each workplace. **Street View** is a plain Google Maps link that opens at the pin; the app does not fetch or store any Google photos.
- **Listings**: one card per place, with its photos, the price each of you pays, one line per trip to work (who, how, minutes and kilometres), a verdict (see **How a home is judged**), and a track you tap to move it along: Considering, Contacted, Viewed, Shortlisted, Chosen. Reject, report, share and delete are under ⋯. The quickest way to add a place is **one tap** (see **Saving a listing in one tap**). Otherwise paste what you have into the box at the top of the form: a whole listing page (open it, Ctrl+A, Ctrl+C), the agent's message, or a link. It fills in the name, rent, address, rooms, deposits, photos and more where the text has them, finds the pin, and never changes what you typed. Reading happens in your browser, and agents' names and numbers are not kept. A link alone can rarely be read, because the listing sites refuse programs; Serumah asks PropertyGuru once and does not try to get around a refusal. One place can hold several links (PropertyGuru, Mudah and so on). Photos can also be added from files or pasted one by one: right-click an image, choose Copy image, then press Ctrl+V in the form. Some sites do not let their photos show elsewhere; those are left out. **Deposits** you leave blank are estimated from the rent as 2 months' deposit, 1 month in advance and half a month for utilities, and marked as an estimate everywhere except on share links, which only show amounts you typed. That is a custom, not a law, so ask the agent. **Compare** puts two to four places side by side (starred and shortlisted ones first) and marks the best value in each row.
- **Workplaces** and **Housemates**: where each of you works and from when to when, who is coming, whether each person drives or takes the train or bus, and the longest trip they accept. Housemates are grouped into those counting towards the split and those who are not; a dropdown sets each person's status.
- **Costs**: pick a place and see what it costs each of you first; the allowance, dates, utilities, split and train-change minutes are folded under **Assumptions**.

## Saving a listing in one tap

Open **+ Add listing** and then **Save listings in one tap**; it shows what your device can do.

- **On a computer:** drag the **Save to Serumah** button to the bookmarks bar. On a listing page, press it. The bookmark reads the page you already have open, in your own browser, and hands it to Serumah, which finds the pin, saves the place and shows the answer: the verdict, the price each, every trip, and where it ranks among your saved homes. **Don't keep it** takes it out again. If the name, rent or location is missing, the form opens instead so you can fill it in. It saves by itself only in the browser where you made the bookmark (it carries a private key), so make one in each browser. The pin comes from the listing's own structured data in the page, not from its visible text, because PropertyGuru also shows you the places you saved there (such as work). **The script lives inside the bookmark, so after an update that changes it, delete the old bookmark and drag the button again.**
- **On Android:** install Serumah from Chrome's menu (Add to Home screen), then pick it in the **Share** menu of the listing app. The form opens with what was shared, for you to check.
- **On an iPhone:** websites cannot join the Share menu there, so copy and paste.

Saving a link that is already here opens the saved home instead of making a second one.

## How a home is judged

Every person's trip is measured the way they travel, for the hours of their workplace. **Own way**, **All drive** and **All train or bus** switch what you see on Listings, the Map and Best areas together.

- Each person has a longest trip they accept: 40 minutes and 20 km by car, or 50 minutes by train or bus, unless you set another on **Housemates**. **Good fit** means easy trips for all, **Okay** means within everyone's limit, **Works for 4 of 5** means one person is at most 5 minutes or 2 km over, and **A stretch** is more than that.
- **Distance counts as well as time.** Rush hour can make a 20 km drive and a 7 km drive take about as long, but the short one is easier every day. Up to 10 km only the minutes matter; from there each extra km counts as one more minute, so 20 km in 22 min counts as 32; past 20 km a drive is too far however quick it is. The bars and colours use this too; the minutes and kilometres shown are always the real ones.
- **"X beats this one"** appears when another saved home costs no more, is no worse for anybody (up to 5 minutes or 2 km of slack), and is clearly cheaper or closer. It never compares a room with a whole unit, or a furnished place with an emptier one.

The rules and their numbers are in `src/lib/trips.ts` and `src/lib/fit.ts`.

## Listing report

The **Report** button (under ⋯ on a listing card, and in the map details) saves one listing as a PDF, A4, usually five pages:

1. **The answer.** The verdict and where the home ranks among your saved ones, what each of you pays a month, to move in and for the whole stay, a line for every housemate against their own limits, then what is good about it and what is worth knowing.
2. **Getting to work.** A street map, who leaves home when on a normal morning, and a card for each workplace with the drive, the train or bus trip step by step, and the last way home.
3. **What it costs.** Rent, utilities and internet, each and for all of you, the allowance, the move-in money, and what changes if one or two people join or leave.
4. **The home and around it.** Its facts and facilities, the nearest stations, and the three nearest named places of each kind.
5. **Against your other homes.** A price against travel chart and a table, best first. Rejected homes are left out; with only one saved home this part is not there.

**Who should see it:** it includes housemate names, who works where, and the names and prices of your other saved homes, so it is for the group and not for an owner or agent (use a share link for them). Your notes and the listing's status are never in it.

The street map is made when you press the button: the same OpenStreetMap tiles the Map page shows (through the server's tile route, or straight from OpenStreetMap when the app runs without a server, so a handful of tiles count against the per-visitor tile limit) and the car route to each workplace from the public OSRM server, one request per workplace. The picture is stitched in your browser and kept only inside the PDF. If the tiles cannot be fetched the report draws a flat schematic map instead (real positions and scale, no streets or routes). Badges on the map are the three stations nearest the listing by straight-line distance. Car times are the typical rush-hour ones from TomTom when they have arrived; otherwise the empty-road times, and the report says so. The PDF has no script and no outside files, and its text can be selected and searched.

## Sharing a listing

Press **Share a read-only link** (under ⋯ on a listing) to copy a link you can send to someone outside the group, such as a parent. The link opens a read-only page with the listing's own facts: photos, rent, rooms, deposits, facilities and a map. It never shows your notes, star, status, housemates, workplaces, commute times or cost split. It needs no access code, and search engines are told to ignore it.

The address is long and random, so it cannot be guessed. Press **Stop sharing** and the link stops working at once; sharing again makes a new address. Deleting the listing also turns its link off. Share links are kept in `shares.json` in the data folder, so back that file up with the others.

## Train and bus times

The app works out each trip by LRT, MRT, Monorail, BRT, the two KTM Komuter lines and Rapid KL buses (feeder buses included), so that you arrive when that workplace starts. The time shown is how long before work you must leave home. It includes walking, waiting and changing (Costs page, under Assumptions, default 5 minutes a change). Where the operator publishes only "every so many minutes", the wait is half of that. A Grab to or from a train is suggested only when it saves more than 15 minutes. **Last way home** is the latest you can leave work and still get home by train or bus. ERL is not covered, and nothing here is live.

The numbers are Prasarana's and KTMB's official weekday timetables from data.gov.my (CC BY 4.0), saved in `src/data/timetable.json` and `src/data/bus.json`. Refresh them with `python scripts/build-timetable.py` (it downloads about 4 MB), then build again. **The current train timetable is valid until 31 Dec 2026 and the buses until 22 Jan 2027, so refresh both in January.** Once the train timetable has ended, the listing details say so.

## Best areas

On the Map page, the "Best areas" switch (a chip on phones) colours the map by how good each spot is for everybody together, deep green being best, and goes to the five best spots, which get numbers and are at least 2 km apart. Tap a number, or anywhere on the map, for a card with each trip, the saved homes within 1 km, the daily needs within a short walk, and buttons that search **PropertyGuru**, **Mudah** and other sites for homes to rent there. **See every trip from here** opens the same full details a saved listing has.

Each person counts by their own way of travelling. Drives come from TomTom's reach areas in 15-minute steps, with the distance estimated; without a TomTom key only the train and bus trips are coloured. Trains and buses use the same timetable search as a listing. The score is the average per person and the longest trip counted equally.

The street part of a train trip is an estimate: the straight line plus 30%, walking at 80 m a minute (up to 15 min), or a Grab at 25 km/h with 4 min to get going (up to 15 min). The numbers are constants at the top of `src/lib/transit.ts` and `src/lib/areas.ts`. Rent is not part of it. It is worked out only while the switch is on, on a 500 m grid.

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

- **Privacy:** addresses and coordinates are sent to free OpenStreetMap services (Nominatim for addresses, OSRM for routes) and map tiles are fetched from openstreetmap.org by your server, which keeps them in `data/tiles` so repeat views are fast and OpenStreetMap sees your server, not each visitor. Nothing else leaves your server. These services are best-effort and have fair-use limits, which is fine for a small group. One more case: if OpenStreetMap finds nothing for a typed Search an area, or for a listing's or workplace's address, and `TOMTOM_KEY` is set, the typed text, or the building's name and town, is sent through your server to TomTom's Search API (2,500 free requests a month, capped here at 30 per 10 minutes). A pin found that way for a listing or workplace is saved like any other pin; search answers are not. Likewise, **Find street photos** sends the listing's coordinates, and the id of a photo you pick, to Mapillary through your server, when `MAPILLARY_TOKEN` is set.
- **Two people saving at once:** both changes are kept. Only when both changed the very same box does the later one win.
- **Drive times** assume empty roads unless `TOMTOM_KEY` is set. Each listing links to Google Maps too.
- **Stations** and their lines on the map come from Wikidata. Rebuild the list with `python scripts/build-stations.py` now and then (needs network).
- Protect the access code like a password: anyone who has it can read and edit everything.

## Commands

`npm run build` build · `npm start` run · `npm test` tests · `npm run lint` lint

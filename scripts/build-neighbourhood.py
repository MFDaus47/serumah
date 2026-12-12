"""Rebuild src/data/neighbourhood.json: where (and what) food, groceries, gyms, laundromats and mosques are in the Klang Valley.
Usage: python scripts/build-neighbourhood.py   (needs network; ~5 small queries to the public Overpass API)

Data: OpenStreetMap contributors, ODbL (https://www.openstreetmap.org/copyright).
Polite by design: one query at a time with a pause between, a generic client name, nothing saved but the compact result.
If the service refuses us (403/406/429) the script stops: it never retries around a block."""
import json, sys, time, datetime, urllib.request, urllib.parse, urllib.error

SOUTH, WEST, NORTH, EAST = 2.5, 101.1, 3.8, 102.1  # the same box the map tiles are limited to
UNIT = 1e-4  # stored positions are whole multiples of 0.0001 degrees (about 11 m) from the south-west corner
CATS = {
    'food': 'nwr["amenity"~"^(restaurant|fast_food|cafe|food_court)$"]',
    'grocery': 'nwr["shop"~"^(supermarket|convenience|grocery)$"]',
    'gym': 'nwr["leisure"="fitness_centre"]',
    'laundry': 'nwr["shop"="laundry"]',
    'mosque': 'nwr["amenity"="place_of_worship"]["religion"="muslim"]',
}
URL = 'https://overpass-api.de/api/interpreter'
PAUSE = 15  # seconds between queries

def fetch(sel):
    q = f'[out:json][timeout:120];{sel}({SOUTH},{WEST},{NORTH},{EAST});out center tags qt;'
    req = urllib.request.Request(URL, data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'neighbourhood-snapshot/1.0'})
    for attempt in (1, 2):
        try:
            return json.load(urllib.request.urlopen(req, timeout=180))['elements']
        except urllib.error.HTTPError as e:
            if e.code in (403, 406, 429): sys.exit(f'Overpass refused us (HTTP {e.code}). Stopping; not trying again.')
            if attempt == 2 or e.code not in (500, 502, 503, 504): sys.exit(f'Overpass error HTTP {e.code}. Stopping.')
        except (TimeoutError, urllib.error.URLError) as e:
            if attempt == 2: sys.exit(f'No answer from Overpass ({e}). Stopping.')
        print('  busy, waiting a minute before one more try'); time.sleep(60)

out = {}
for i, (cat, sel) in enumerate(CATS.items()):
    if i: time.sleep(PAUSE)
    best = {}  # position -> name; a place mapped twice (a node inside its own building outline) is one place, keeping the named copy
    for e in fetch(sel):
        lat, lng = (e['lat'], e['lon']) if e['type'] == 'node' else (e['center']['lat'], e['center']['lon']) if 'center' in e else (None, None)
        if lat is None: continue
        t = e.get('tags', {})
        name = (t.get('name:en') or t.get('name') or t.get('brand') or '').strip()[:60]
        p = (round((lat - SOUTH) / UNIT), round((lng - WEST) / UNIT))
        if p not in best or (name and not best[p]): best[p] = name
    pts = sorted(best)
    out[cat] = {'p': [n for p in pts for n in p], 'n': [best[p] for p in pts]}  # p: lat, lng, lat, lng, ...; n: one name per place ('' when unnamed)
    print(f'{cat}: {len(pts)} places, {sum(1 for p in pts if best[p])} named')
json.dump({'v': 2, 'source': 'OpenStreetMap contributors (ODbL)', 'fetched': datetime.date.today().isoformat(), 'south': SOUTH, 'west': WEST, 'unit': UNIT, 'cats': out}, open('src/data/neighbourhood.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)

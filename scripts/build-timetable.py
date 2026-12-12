"""Rebuild src/data/timetable.json from Prasarana's official rail timetable (GTFS) on data.gov.my, licence CC BY 4.0.
Usage: python scripts/build-timetable.py [path/to/gtfs_rapid_rail_kl.zip]   (downloads the zip, about 80 KB, when no path is given)

Kept: run times between stops (one template trip per direction on weekdays) and how often trains come, by time of day.
Not in this data: KTM Komuter and ERL (separate feeds), live delays, or walking time between platforms at interchanges.
"""
import csv, io, json, math, re, sys, urllib.request, zipfile, collections

URL = 'https://api.data.gov.my/gtfs-static/prasarana?category=rapid-rail-kl'
RAIL = {'LRT', 'MRT', 'Monorail'}
MATCH_M = 250   # a timetable stop counts as one of our stations when within this distance
SAME_NAME_M = 800  # stops with the same name this close are one interchange station

raw = open(sys.argv[1], 'rb').read() if len(sys.argv) > 1 else urllib.request.urlopen(URL, timeout=60).read()
z = zipfile.ZipFile(io.BytesIO(raw))
def table(name):
    n = next(i for i in z.namelist() if i.endswith(name + '.txt') and not i.startswith('__MACOSX'))
    return list(csv.DictReader(io.TextIOWrapper(z.open(n), encoding='utf-8-sig')))

routes = {r['route_id']: r for r in table('routes') if r['category'] != 'BRT'}  # the Sunway BRT is a bus: not a train option
trips = {t['trip_id']: t for t in table('trips')}
stops = {s['stop_id']: s for s in table('stops') if s['route_id'] in routes or s['category'] != 'BRT'}
cal = table('calendar')
end = max(c['end_date'] for c in cal)
DAY = {'MonFri': 'wd', 'Sat': 'sa', 'Sun': 'su'}

def sec(t):
    h, m, s = map(int, t.split(':'))
    return h * 3600 + m * 60 + s
def mins(x): return round(x / 60, 1)

# ---- our stations: which timetable stop is which station
ours = json.load(open('src/data/stations.json', encoding='utf8'))
ours = [s for s in ours if RAIL & set(s.get('kinds') or [s['kind']])]
def hav(a, b, c, d):
    R, p1, p2 = 6371000, math.radians(a), math.radians(c)
    x = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(d - b) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(x))
sid = {}
for k, s in stops.items():
    lat, lon = float(s['stop_lat']), float(s['stop_lon'])
    best = min(ours, key=lambda o: hav(lat, lon, o['lat'], o['lng']))
    if hav(lat, lon, best['lat'], best['lng']) <= MATCH_M: sid[k] = best['id']

# ---- group stops into interchange stations: same station id, or same name close together
parent = {k: k for k in stops}
def find(x):
    while parent[x] != x: parent[x] = parent[parent[x]]; x = parent[x]
    return x
def union(a, b): parent[find(a)] = find(b)
norm = lambda s: re.sub(r'\s+', ' ', s).strip().upper()
ids = list(stops)
for i, a in enumerate(ids):
    for b in ids[i + 1:]:
        sa, sb = stops[a], stops[b]
        d = hav(float(sa['stop_lat']), float(sa['stop_lon']), float(sb['stop_lat']), float(sb['stop_lon']))
        if (a in sid and sid.get(a) == sid.get(b)) or (norm(sa['stop_name']) == norm(sb['stop_name']) and d <= SAME_NAME_M): union(a, b)
roots = {}
for k in stops: roots.setdefault(find(k), len(roots))
gi = {k: roots[find(k)] for k in stops}

def pretty(n):
    return ' '.join(w if w in ('KL', 'USJ', 'SS', 'PJ', 'UKM', 'LRT', 'MRT', 'KTM') else w.capitalize() for w in norm(n).split(' '))
groups = [{} for _ in roots]
for k, g in gi.items():
    d = groups[g]
    d.setdefault('n', pretty(stops[k]['stop_name']))
    if k in sid: d['s'] = sid[k]
for g in groups:  # name a group after our station when we have one
    if 's' in g: g['n'] = next(o['name'] for o in ours if o['id'] == g['s'])

# ---- one entry per line
by = collections.defaultdict(list)
for x in table('stop_times'): by[x['trip_id']].append(x)
for v in by.values(): v.sort(key=lambda x: int(x['stop_sequence']))
freq = collections.defaultdict(list)
for f in table('frequencies'): freq[f['trip_id']].append(f)

def hw(trip_id):
    return [[sec(f['start_time']) // 60, sec(f['end_time']) // 60, round(int(f['headway_secs']) / 60, 1)] for f in freq.get(trip_id, [])]

lines = []
for rid, r in routes.items():
    tid = {(t['direction_id'], DAY.get(t['service_id'])): k for k, t in trips.items() if t['route_id'] == rid and DAY.get(t['service_id'])}
    a, b = by[tid['0', 'wd']], by[tid['1', 'wd']]
    t0, t1 = sec(a[0]['departure_time']), sec(b[0]['departure_time'])
    back = {x['stop_id']: x for x in b}
    entries = []
    for x in a:
        y = back[x['stop_id']]
        entries.append([x['stop_id'], gi[x['stop_id']], mins(sec(x['arrival_time']) - t0), mins(sec(x['departure_time']) - t0), mins(sec(y['arrival_time']) - t1), mins(sec(y['departure_time']) - t1)])
    lines.append({'id': rid, 'name': r['route_long_name'], 'color': r['route_color'], 'kind': r['category'], 'stops': entries,
                  'hw': [{d: hw(tid[dr, d]) for d in ('wd', 'sa', 'su') if (dr, d) in tid} for dr in ('0', '1')]})

out = {'v': 1, 'source': 'Prasarana Malaysia, via data.gov.my (CC BY 4.0)', 'serviceEnd': f'{end[:4]}-{end[4:6]}-{end[6:]}', 'groups': groups, 'lines': lines}
json.dump(out, open('src/data/timetable.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)

# ---- report, so a human can check the matching
interch = [g for g in set(gi.values()) if sum(1 for k in gi if gi[k] == g) > 1]
print(f"{len(lines)} lines, {sum(len(l['stops']) for l in lines)} stops, {len(groups)} stations ({len(interch)} interchanges), service until {out['serviceEnd']}")
print(f"matched to our stations: {sum(1 for g in groups if 's' in g)} of {len(groups)}; not matched:", [g['n'] for g in groups if 's' not in g])
close = [(stops[a]['stop_name'], stops[b]['stop_name'], round(hav(float(stops[a]['stop_lat']), float(stops[a]['stop_lon']), float(stops[b]['stop_lat']), float(stops[b]['stop_lon']))))
         for i, a in enumerate(ids) for b in ids[i + 1:] if gi[a] != gi[b] and hav(float(stops[a]['stop_lat']), float(stops[a]['stop_lon']), float(stops[b]['stop_lat']), float(stops[b]['stop_lon'])) < 300]
print('different stations closer than 300 m (check these are not missed interchanges):', close)
dup = collections.Counter(g['s'] for g in groups if 's' in g)
print('two groups sharing one of our stations:', [k for k, v in dup.items() if v > 1])

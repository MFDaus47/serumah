"""Rebuild src/data/timetable.json (trains) and src/data/bus.json (buses) from the official timetables (GTFS) on data.gov.my, licence CC BY 4.0.
Usage: python scripts/build-timetable.py [folder with rail.zip, ktmb.zip, bus.zip and feeder.zip]   (downloads them, about 4 MB, when no folder is given)

Weekdays only: this is about getting to work. Kept: how long each run takes between stops, and when it starts (exact times, or "every N minutes"
where that is all the operator publishes). Not in this data: ERL, live delays, or walking time between platforms.
A bus route keeps one set of travel times, those of its run closest to 7:30 in the morning. Trains keep every one.
Both files: nodes [name, lat, lng, our station id], lines [name, colour, kind], runs {l: line, s: nodes, t: minutes from the start, d: starts | f: [from, to, every]}.
"""
import csv, io, json, math, os, re, sys, urllib.request, zipfile, collections

API = 'https://api.data.gov.my/gtfs-static/'
FEEDS = {'rail': 'prasarana?category=rapid-rail-kl', 'ktmb': 'ktmb', 'bus': 'prasarana?category=rapid-bus-kl', 'feeder': 'prasarana?category=rapid-bus-mrtfeeder'}
KTM = {'KC05_KB18', 'KA15_KD19'}  # the two Klang Valley Komuter lines; the rest of the feed is intercity, ETS and the north and south
MATCH_M = {'KTM': 600}  # metres: a timetable stop counts as one of our stations when this close (KTM positions are rougher, and its stations far apart); 250 for the rest
SAME_NAME_M = 800   # rail stops with the same name this close are one interchange station
PEAK = 7 * 60 + 30

def hav(a, b, c, d):
    p1, p2 = math.radians(a), math.radians(c)
    x = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(d - b) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(x))
def minute(t):
    h, m, s = map(int, t.split(':')); return h * 60 + m + s / 60
def tidy(x): x = round(x, 1); return int(x) if x == int(x) else x
KEEP = {'KL', 'USJ', 'SS', 'PJ', 'UKM', 'LRT', 'MRT', 'KTM', 'BRT', 'PWTC', 'KLCC', 'UM', 'PPR', 'SK', 'SMK', 'TNB', 'MRR2', 'LDP', 'IOI', 'UITM', 'UPM', 'HKL', 'JPJ', 'KLIA'}
def pretty(n):  # 'AJ309 AMPANG WATERFRONT 2 (TIMUR)' -> 'Ampang Waterfront 2 (Timur)'
    n = re.sub(r'^[A-Z]{2}\d+[A-Z]?\s+(?=\S)', '', re.sub(r'\s+', ' ', n).strip().upper())
    return re.sub(r"[^\s/(),-]+", lambda m: m[0] if m[0] in KEEP else m[0].capitalize(), n)

class Feed:
    def __init__(self, name):
        raw = open(os.path.join(sys.argv[1], name + '.zip'), 'rb').read() if len(sys.argv) > 1 else urllib.request.urlopen(API + FEEDS[name], timeout=120).read()
        self.z = zipfile.ZipFile(io.BytesIO(raw))
        self.routes = {r['route_id']: r for r in self.table('routes')}
        self.stops = {s['stop_id']: (s['stop_name'], float(s['stop_lat']), float(s['stop_lon']), s) for s in self.table('stops')}
        days = {c['service_id']: c for c in self.table('calendar')}
        self.week = {k for k, c in days.items() if all(c[d] == '1' for d in ('monday', 'tuesday', 'wednesday', 'thursday', 'friday')) and c['sunday'] == '0'}
        self.until = max(days[k]['end_date'] for k in self.week)
        by = collections.defaultdict(list)
        for x in self.table('stop_times'): by[x['trip_id']].append(x)
        freq = collections.defaultdict(list)
        for f in self.table('frequencies'): freq[f['trip_id']].append([tidy(minute(f['start_time'])), tidy(minute(f['end_time'])), tidy(int(f['headway_secs']) / 60)])
        self.trips = []  # (route, stops, minutes from the start, start, bands)
        for t in self.table('trips'):
            v = sorted(by[t['trip_id']], key=lambda x: int(x['stop_sequence']))
            if t['service_id'] not in self.week or len(v) < 2: continue
            go = [minute(x['departure_time']) for x in v]
            self.trips.append((t['route_id'], tuple(x['stop_id'] for x in v), tuple(tidy(x - go[0]) for x in go), tidy(go[0]), sorted(freq.get(t['trip_id'], []))))
    def table(self, name):
        n = [i for i in self.z.namelist() if i.endswith(name + '.txt') and not i.startswith('__MACOSX')]
        return list(csv.DictReader(io.TextIOWrapper(self.z.open(n[0]), encoding='utf-8-sig'))) if n else []

ours = json.load(open('src/data/stations.json', encoding='utf8'))
def station(lat, lng, kinds):
    near = [(hav(lat, lng, o['lat'], o['lng']), o) for o in ours if kinds & set(o.get('kinds') or [o['kind']])]
    d, o = min(near, key=lambda x: x[0]); return o if d <= MATCH_M.get(min(kinds), 250) else None

class Out:
    def __init__(self): self.nodes, self.lines, self.runs, self.at = [], [], [], {}
    def line(self, *l):
        if list(l) not in self.lines: self.lines.append(list(l))
        return self.lines.index(list(l))
    def run(self, line, stops, t, starts, bands):
        self.runs.append({'l': line, 's': [self.at[k] for k in stops], 't': list(t), **({'f': bands} if bands else {'d': sorted(set(starts))})})
    def save(self, file, source, until):
        out = {'v': 2, 'source': source, 'until': f'{until[:4]}-{until[4:6]}-{until[6:]}', 'nodes': self.nodes, 'lines': self.lines, 'runs': self.runs}
        json.dump(out, open(file, 'w', encoding='utf8', newline='\n'), separators=(',', ':'), ensure_ascii=False)
        print(f"{file}: {len(self.lines)} lines, {len(self.runs)} runs, {len(self.nodes)} stops, until {out['until']}, {os.path.getsize(file) // 1024} KB")

# ---- trains ------------------------------------------------------------------------------------------------------------------
rail, ktm = Feed('rail'), Feed('ktmb')
trains = Out()
rail.trips = [t for t in rail.trips if rail.routes[t[0]]['category'] != 'BRT']  # a bus; it is in the bus file
ktm.trips = [t for t in ktm.trips if t[0] in KTM]
stops = [(('rail', k), *rail.stops[k][:3], {'LRT', 'MRT', 'Monorail'}) for k in sorted({s for t in rail.trips for s in t[1]})] + [(('ktm', k), *ktm.stops[k][:3], {'KTM'}) for k in sorted({s for t in ktm.trips for s in t[1]})]
parent = list(range(len(stops))); sid = [station(s[2], s[3], s[4]) for s in stops]
def find(i):
    while parent[i] != i: i = parent[i]
    return i
norm = lambda s: re.sub(r'\s+', ' ', s).strip().upper()
for i, a in enumerate(stops):
    for j in range(i + 1, len(stops)):
        b = stops[j]
        same_station = sid[i] and sid[j] and sid[i]['id'] == sid[j]['id']
        if same_station or (a[0][0] == b[0][0] and norm(a[1]) == norm(b[1]) and hav(a[2], a[3], b[2], b[3]) <= SAME_NAME_M): parent[find(j)] = find(i)
index = {}
for i, s in enumerate(stops):
    r = find(i)
    if r not in index:
        o = next((sid[k] for k in range(len(stops)) if find(k) == r and sid[k]), None)
        index[r] = len(trains.nodes); trains.nodes.append([o['name'], round(o['lat'], 5), round(o['lng'], 5), o['id']] if o else [pretty(s[1]), round(s[2], 5), round(s[3], 5)])
    trains.at[s[0]] = index[r]
for rid, seq, t, start, bands in rail.trips:
    r = rail.routes[rid]; trains.run(trains.line(r['route_long_name'], r['route_color'], 'Monorail' if r['category'] == 'MRL' else r['category']), [('rail', k) for k in seq], t, [start], bands)
same = collections.defaultdict(list)
for rid, seq, t, start, _ in ktm.trips: same[rid, seq, t].append(start)
for (rid, seq, t), starts in same.items():
    r = ktm.routes[rid]; trains.run(trains.line('KTM ' + r['route_short_name'], r['route_color'], 'KTM'), [('ktm', k) for k in seq], t, starts, None)
trains.save('src/data/timetable.json', 'Prasarana and KTMB, via data.gov.my (CC BY 4.0)', rail.until)  # KTMB republishes its file every few days with an end date only days ahead, so that date says nothing
print('  trains not matched to one of our stations:', [n[0] for n in trains.nodes if len(n) < 4])
dup = collections.Counter(n[3] for n in trains.nodes if len(n) > 3); print('  two nodes for one of our stations:', [k for k, v in dup.items() if v > 1])
print('  closer than 300 m but not one interchange (a walk joins them):', [(a[0], b[0]) for i, a in enumerate(trains.nodes) for b in trains.nodes[i + 1:] if hav(a[1], a[2], b[1], b[2]) < 300])

# ---- buses -------------------------------------------------------------------------------------------------------------------
buses = Out(); until = []
for name in ('bus', 'feeder'):
    f = Feed(name); until.append(f.until); pat = collections.defaultdict(list)
    for t in f.trips: pat[t[0], t[1]].append(t)
    for (rid, seq), ts in pat.items():
        r = f.routes[rid]; brt = r.get('route_id') == 'B1000'
        for k in seq:
            if (name, k) not in buses.at: s = f.stops[k]; buses.at[name, k] = len(buses.nodes); buses.nodes.append([pretty(s[0]), round(s[1], 5), round(s[2], 5)])
        off = lambda t: min((0 if a <= PEAK < b else min(abs(a - PEAK), abs(b - PEAK)) for a, b, _ in t[4]), default=abs(t[3] - PEAK))
        peak = min(ts, key=off)
        buses.run(buses.line('BRT Sunway Line' if brt else 'Bus ' + (r['route_short_name'] or r['route_long_name']).strip(), '115740' if brt else '0a7d5a', 'Bus'), [(name, k) for k in seq], [round(x) for x in peak[2]],
                  [round(t[3]) for t in ts], sorted(b for t in ts for b in t[4]))
buses.save('src/data/bus.json', 'Rapid KL, via data.gov.my (CC BY 4.0)', min(until))

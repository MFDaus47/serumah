"""Rebuild src/data/stations.json from Wikidata. Usage: python scripts/build-stations.py  (needs network)"""
import json, re, subprocess, urllib.request, urllib.parse
q = open('scripts/stations.rq', encoding='utf8').read()
req = urllib.request.Request('https://query.wikidata.org/sparql?' + urllib.parse.urlencode({'query': q}),
    headers={'Accept': 'application/sparql-results+json', 'User-Agent': 'RentalFinderPersonal/1.0 (student project)'})
rows = json.load(urllib.request.urlopen(req, timeout=90))['results']['bindings']
KIND = {'Ampang line': 'LRT', 'Sri Petaling line': 'LRT', 'Kelana Jaya line': 'LRT', 'Shah Alam line': 'LRT', 'Kajang line': 'MRT', 'Putrajaya line': 'MRT', 'MRT Circle Line': 'MRT',
        'KL Monorail': 'Monorail', 'KTM ETS': 'KTM', 'KTM West Coast railway line': 'KTM', 'Seremban Line': 'KTM', 'Port Klang Line': 'KTM', 'Skypark Link': 'KTM',
        'KLIA Ekspres': 'ERL', 'KLIA Transit': 'ERL'}  # BRT Sunway and Putrajaya Monorail are skipped: not train options for this app
by = {}
for r in rows:
    i = r['s']['value'].rsplit('/', 1)[1]
    m = re.match(r'Point\(([-\d.]+) ([-\d.]+)\)', r['c']['value'])
    e = by.setdefault(i, {'name': r['sLabel']['value'], 'lat': float(m.group(2)), 'lng': float(m.group(1)), 'lines': set(), 'state': set()})
    if 'lineLabel' in r: e['lines'].add(r['lineLabel']['value'])
    if 'stateLabel' in r: e['state'].add(r['stateLabel']['value'])
    if 'closed' in r: e['state'].add('closed')
out = []
for i, e in by.items():
    if e['state'] and 'in use' not in e['state'] or 'closed' in e['state']: continue  # skip planned, under construction, postponed, closed
    lines = sorted(l for l in e['lines'] if l in KIND)
    name = e['name']
    kinds = {KIND[l] for l in lines}
    if not kinds:  # no known line: fall back to the label
        k = next((k for k, w in [('Monorail', 'monorail'), ('MRT', 'mrt'), ('LRT', 'lrt'), ('KTM', 'ktm|komuter')] if re.search(w, name, re.I)), None)
        if not k or re.search(r'BRT|Q\d+', name): continue
        kinds = {k}
    if re.fullmatch(r'Q\d+', name): continue
    clean = re.sub(r'\s+(LRT|MRT|KTM|Komuter|Monorail)?\s*(station|Station)$', '', name).strip()
    order = ['MRT', 'LRT', 'Monorail', 'KTM', 'ERL']
    ks = sorted(kinds, key=order.index)
    out.append({'id': i, 'name': clean, 'kind': ks[0], 'kinds': ks, 'lat': round(e['lat'], 5), 'lng': round(e['lng'], 5), 'lines': lines})
json.dump(out, open('src/data/stations.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(len(out), 'stations')

"""Baut daten/parkhaeuser.json aus OpenStreetMap (ODbL). Ein- bis zweimal im Jahr reicht.
Aufruf: python3 werkzeuge/parkhaeuser.py [vorhandene-overpass-antwort.json]
Format je Parkhaus: [Gebühr (1 ja, 2 nein, 0 unbekannt), lat, lon, dlat, dlon, ...] in 1/100000 Grad, Punkte als Differenz zum vorigen."""
import json, math, sys, urllib.parse, urllib.request
from pathlib import Path

FRAGE = '[out:json][timeout:100];area["ISO3166-1"="DE"][admin_level=2]->.d;way(area.d)[amenity=parking][parking="multi-storey"];out tags geom;'

def vereinfache(p, tol=3.0):
    """Douglas-Peucker, Toleranz in Metern."""
    if len(p) < 3: return p
    k = math.cos(math.radians(p[0][0])); xy = [((b - p[0][1]) * 111320 * k, (a - p[0][0]) * 111320) for a, b in p]
    (x1, y1), (x2, y2) = xy[0], xy[-1]; l = math.hypot(x2 - x1, y2 - y1)
    d = [abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / l if l > .01 else math.hypot(x - x1, y - y1) for x, y in xy]
    i = max(range(len(d)), key=d.__getitem__)
    return vereinfache(p[:i + 1], tol)[:-1] + vereinfache(p[i:], tol) if d[i] > tol else [p[0], p[-1]]

if len(sys.argv) > 1: roh = json.load(open(sys.argv[1]))
else: roh = json.load(urllib.request.urlopen('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': FRAGE}).encode(), timeout=120))
aus = []
for e in roh['elements']:
    p = [(round(g['lat'], 6), round(g['lon'], 6)) for g in e['geometry']]
    if len(p) < 4 or p[0] != p[-1]: continue
    p = [(round(a * 1e5), round(b * 1e5)) for a, b in vereinfache(p)[:-1]]
    if len(p) < 3: continue
    z = [{'yes': 1, 'no': 2}.get(e['tags'].get('fee'), 0), *p[0]]
    for (a, b), (c, d) in zip(p, p[1:]): z += [c - a, d - b]
    aus.append(z)
ziel = Path(__file__).resolve().parent.parent / 'daten' / 'parkhaeuser.json'
ziel.write_text(json.dumps(aus, separators=(',', ':')))
print(len(aus), 'Parkhäuser,', ziel.stat().st_size // 1024, 'KB')

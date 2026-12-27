"""Ordnet Stationen Apples eigenem Eintrag zu und ergänzt daten/apple.json ({Stations-ID: Place ID}). Nur auf dem Mac, braucht swiftc.
Aufruf: python3 werkzeuge/apple_eintraege.py LAT LON [ANZAHL] [KM]   (die nächsten ANZAHL noch nicht geprüften Stationen, Standard 45, etwa eine Minute;
KM = halbe Kantenlänge des Gebiets, Standard 1.3)"""
import json, math, re, subprocess, sys, urllib.request
from pathlib import Path

ORDNER = Path(__file__).resolve().parent.parent
ZIEL, STAND, PROG = ORDNER / 'daten/apple.json', ORDNER / '.claude/apple-geprueft.json', ORDNER / '.claude/apple_suche'
MARKEN = ['berliner stadtwerke', 'ubitricity', 'qwello', 'eze', 'e.on', 'totalenergies', 'vattenfall', 'wirelane', 'shell', 'chargepoint', 'allego', 'enbw', 'ewe', 'aral', 'ionity',
          'reev', 'lidl', 'kaufland', 'aldi', 'tesla', 'fastned', 'pfalzwerke', 'mer', 'eviny', 'charge it', 'q-park', 'contipark', 'n-ergie', 'edeka', 'ikea', 'getec', 'compleo', 'wattif', 'jolt', 'wemag', 'moon', 'ecarup', 'techem']

def marke(name):
    n = name.lower().replace('bp europa', 'aral')
    m = next((m for m in MARKEN if re.search(r'(?<!\w)' + re.escape(m) + r'(?!\w)', n)), None)
    return 'shell' if m == 'ubitricity' else m  # ubitricity gehört zu Shell, Apple führt beide Namen
kurz = lambda n: re.sub(r'\s+(gmbh|ag|se|kg|& co\.? ?kg)\b.*', '', n.lower()).strip()
def waehle(betreiber, treffer):
    """Nur derselbe Betreiber im Umkreis von 40 m zählt. Lieber kein Eintrag als ein falscher."""
    b = marke(betreiber)
    p = sorted((d, i) for i, n, d in treffer if (b and marke(n) == b and d <= 40) or (kurz(n) == kurz(betreiber) and d <= 15))
    return p[0][1] if p else None

def main():
    lat, lon, anzahl = float(sys.argv[1]), float(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else 45
    km = float(sys.argv[4]) if len(sys.argv) > 4 else 1.3; dy, dx = km / 111, km / 67
    lies = lambda p, sonst: json.loads(p.read_text()) if p.exists() else sonst
    tabelle, geprueft = lies(ZIEL, {}), set(lies(STAND, []))
    url = f'https://api.mobidata-bw.de/ocpdb/api/ocpi/3.0/locations?exclude_source_uid=bnetza_api&lat_min={lat-dy:.4f}&lat_max={lat+dy:.4f}&lon_min={lon-dx:.4f}&lon_max={lon+dx:.4f}&limit=499'
    d = json.load(urllib.request.urlopen(url, timeout=40)); orte = d.get('data') or d.get('items') or []
    weg = lambda l: math.hypot((float(l['coordinates']['latitude']) - lat), (float(l['coordinates']['longitude']) - lon) * .62)
    offen = sorted((l for l in orte if str(l['id']) not in geprueft), key=weg)[:anzahl]
    if not PROG.exists(): subprocess.run(['swiftc', str(ORDNER / 'werkzeuge/apple_suche.swift'), '-o', str(PROG)], check=True)
    ein = ''.join(f"{l['id']}\t{l['coordinates']['latitude']}\t{l['coordinates']['longitude']}\n" for l in offen)
    aus = subprocess.run([str(PROG)], input=ein, capture_output=True, text=True).stdout
    funde, fertig = {}, []
    for z in aus.splitlines():
        t = z.split('\t')
        if t[1] == 'fertig': fertig.append(t[0])
        elif len(t) == 4: funde.setdefault(t[0], []).append((t[1], t[2], int(t[3])))
    neu = 0
    for l in offen:
        i = str(l['id'])
        if i not in fertig: continue
        name = (l.get('operator') or {}).get('name') or ''; e = waehle(name, funde.get(i, []))
        if e: tabelle[i] = e; neu += 1
        else: print('ohne Eintrag:', name, '|', l.get('address'), '|', [(n, d) for _, n, d in funde.get(i, [])][:3])
    ZIEL.write_text(json.dumps(tabelle, separators=(',', ':'), sort_keys=True)); STAND.write_text(json.dumps(sorted(geprueft | set(fertig))))
    print(f'{len(orte)} Stationen im Gebiet, {len(fertig)} geprüft, {neu} zugeordnet, {len(tabelle)} insgesamt')
if __name__ == '__main__': main()

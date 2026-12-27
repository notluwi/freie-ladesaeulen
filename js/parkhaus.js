// Steht eine Säule im Parkhaus? Zuerst zählt, was der Betreiber im Namen schreibt, dann der Umriss aus OpenStreetMap.
const RASTER = 1000; // 0,01 Grad in 1/100000 Grad
const felder = new Map(), bekannt = new WeakMap();
let version = 0;

export function setzeParkhaeuser(liste) {
  felder.clear(); version++;
  for (const [gebuehr, ...z] of liste) {
    const p = [[z[0], z[1]]];
    for (let i = 2; i < z.length; i += 2) { const [a, b] = p[p.length - 1]; p.push([a + z[i], b + z[i + 1]]); }
    const y = p.map(q => Math.floor(q[0] / RASTER)), x = p.map(q => Math.floor(q[1] / RASTER)), h = { gebuehr, p };
    for (let j = Math.min(...y); j <= Math.max(...y); j++) for (let i = Math.min(...x); i <= Math.max(...x); i++) {
      const k = j + '_' + i; if (!felder.has(k)) felder.set(k, []); felder.get(k).push(h);
    }
  }
}
function umriss(lat, lon) {
  const y = lat * 1e5, x = lon * 1e5;
  return (felder.get(Math.floor(y / RASTER) + '_' + Math.floor(x / RASTER)) || []).find(({ p }) => {
    let drin = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [yi, xi] = p[i], [yj, xj] = p[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) drin = !drin;
    }
    return drin;
  });
}
/* null oder { gebuehr: 'ja' | 'nein' | null, laut: 'betreiber' | 'osm' } */
export function parkhausVon(s) {
  let m = bekannt.get(s);
  if (!m || m.version !== version) {
    const u = umriss(s.lat, s.lon);
    m = { version, wert: s.parkhausName || u ? { gebuehr: [null, 'ja', 'nein'][u?.gebuehr || 0], laut: s.parkhausName ? 'betreiber' : 'osm' } : null };
    bekannt.set(s, m);
  }
  return m.wert;
}
export async function ladeParkhaeuser() { setzeParkhaeuser(await (await fetch('daten/parkhaeuser.json')).json()); }

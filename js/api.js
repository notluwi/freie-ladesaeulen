// Datenzugriff: MobiData BW (Stationen, Status, Preise) und Photon (Ortssuche). Beides offen, ohne Schlüssel.
import { leseStation, leseTarif, REGISTER } from './daten.js';

const BASIS = 'https://api.mobidata-bw.de/ocpdb/api/public/ocpi/3.0';
const QUELLEN = ['chargecloud', 'ecomovement', 'enbw', 'tesla', 'wirelane', 'ewe', 'e_clearing_net', 'smatrics', 'eulektro', 'inergia', 'midorion', 'taubert'].map(q => 'datex2_' + q);
const SEITE = 499;            // ab 500 drosselt die Schnittstelle
const GLEICHZEITIG = 4;
const FELD = { lat: 0.06, lon: 0.1 };
const FRISCH = 10 * 60e3;     // danach wird ein Kartenfeld ganz neu geladen
const REGISTER_FRISCH = 24 * 3600e3; // das Register ändert sich nur alle paar Wochen
const TARIF_FRISCH = 12 * 3600e3;

let laufend = 0;
const warten = [];
async function hole(pfad, versuch = 0) {
  if (laufend >= GLEICHZEITIG) await new Promise(r => warten.push(r)); else laufend++;
  let antwort;
  try {
    antwort = await fetch(BASIS + pfad, { signal: AbortSignal.timeout(30000) });
    if (antwort.ok) return await antwort.json();
  } finally {
    const naechster = warten.shift();
    if (naechster) naechster(); else laufend--;
  }
  if ((antwort.status === 429 || antwort.status >= 500) && versuch < 2) {
    await new Promise(r => setTimeout(r, 2500 * (versuch + 1)));
    return hole(pfad, versuch + 1);
  }
  throw new Error('Antwort ' + antwort.status);
}
async function alleSeiten(pfad) {
  const items = [];
  for (let offset = 0; ;) {
    const d = await hole(`${pfad}&limit=${SEITE}${offset ? '&offset=' + offset : ''}`);
    items.push(...d.items); offset += d.items.length;
    if (!d.items.length || offset >= d.total_count) return items;
  }
}

/* ---------- Stationen in Kartenfeldern ---------- */
const felder = new Map();      // Schlüssel -> { zeit, stationen: Map, lauf }
const orte = (k) => { const [y, x] = k.split('_').map(Number); return { y, x }; };
const kasten = (y0, y1, x0, x1) => `lat_min=${(y0 * FELD.lat).toFixed(4)}&lat_max=${(y1 * FELD.lat).toFixed(4)}&lon_min=${(x0 * FELD.lon).toFixed(4)}&lon_max=${(x1 * FELD.lon).toFixed(4)}`;
const feldVon = s => `${Math.floor(s.lat / FELD.lat)}_${Math.floor(s.lon / FELD.lon)}`;

export function felderIn({ sued, nord, west, ost }) {
  const aus = [], my = (sued + nord) / 2 / FELD.lat - .5, mx = (west + ost) / 2 / FELD.lon - .5;
  for (let y = Math.floor(sued / FELD.lat); y <= Math.floor(nord / FELD.lat); y++)
    for (let x = Math.floor(west / FELD.lon); x <= Math.floor(ost / FELD.lon); x++) aus.push([y, x]);
  return aus.sort((a, b) => Math.hypot(a[0] - my, a[1] - mx) - Math.hypot(b[0] - my, b[1] - mx)).map(([y, x]) => `${y}_${x}`);
}

/* Säulen ohne Live-Meldung kommen nach den Live-Daten dazu. Klappt das nicht, bleibt es bei den Live-Säulen. */
async function ladeRegister(k, f, gesehen) {
  if (f.registerLauf || Date.now() - (f.registerZeit || 0) < REGISTER_FRISCH) return;
  f.registerLauf = true;
  const { y, x } = orte(k);
  try {
    const roh = await alleSeiten(`/locations?source_uid=${REGISTER}&${kasten(y, y + 1, x, x + 1)}`);
    f.register = roh.map(leseStation).filter(s => s.lat && s.punkte.length && feldVon(s) === k);
    f.registerZeit = Date.now(); gesehen();
  } catch { /* beim nächsten Laden wieder */ } finally { f.registerLauf = false; }
}

/* Lädt fehlende Felder, die Mitte zuerst. gesehen() läuft nach jedem fertigen Feld. */
export async function ladeFelder(schluessel, gesehen) {
  const fehler = [];
  await Promise.all(schluessel.map(async k => {
    let f = felder.get(k);
    if (f && !f.lauf && Date.now() - f.zeit < FRISCH) { ladeRegister(k, f, gesehen); return; }
    if (!f) felder.set(k, f = { zeit: 0, stationen: new Map(), lauf: null });
    f.lauf ||= (async () => {
      const zeit = Date.now(), { y, x } = orte(k);
      const roh = await alleSeiten(`/locations?exclude_source_uid=bnetza_api&${kasten(y, y + 1, x, x + 1)}`);
      f.stationen = new Map(roh.map(leseStation).filter(s => s.lat && s.punkte.length && feldVon(s) === k).map(s => [s.id, s]));
      f.zeit = f.live = zeit;
    })().finally(() => { f.lauf = null; });
    try { await f.lauf; gesehen(); ladeRegister(k, f, gesehen); } catch (e) { fehler.push(e); if (!f.zeit) felder.delete(k); }
  }));
  if (fehler.length) throw fehler[0];
}

/* Holt nur, was sich in den sichtbaren Feldern seit dem letzten Abruf geändert hat. */
export async function aktualisiere(schluessel) {
  const da = schluessel.filter(k => felder.get(k)?.zeit);
  if (!da.length) return;
  const ys = da.map(k => orte(k).y), xs = da.map(k => orte(k).x), jetzt = Date.now();
  const seit = new Date(Math.min(...da.map(k => felder.get(k).live)) - 60e3).toISOString().slice(0, 19) + 'Z';
  const roh = await alleSeiten(`/locations?exclude_source_uid=bnetza_api&modified_since=${seit}&${kasten(Math.min(...ys), Math.max(...ys) + 1, Math.min(...xs), Math.max(...xs) + 1)}`);
  for (const s of roh.map(leseStation)) felder.get(feldVon(s))?.stationen.set(s.id, s);
  da.forEach(k => { felder.get(k).live = jetzt; });
}

export async function ladeStation(id) {
  const s = leseStation(await hole('/locations/' + encodeURIComponent(id)));
  if (!s.register) felder.get(feldVon(s))?.stationen.set(s.id, s);
  return s;
}
export const alleStationen = () => [...felder.values()].flatMap(f => [...f.stationen.values(), ...(f.register || [])]);
export const istGeladen = k => !!felder.get(k)?.zeit;
export const standVon = schluessel => { const z = schluessel.map(k => felder.get(k)?.live).filter(Boolean); return z.length ? Math.min(...z) : null; };

/* ---------- Preise ---------- */
export const tarife = new Map();
export async function ladeTarife(gesehen) {
  await Promise.all(QUELLEN.map(async q => {
    const name = 'tarife2:' + q;
    let alt = null;
    try { alt = JSON.parse(localStorage.getItem(name)); } catch { /* unlesbar: neu laden */ }
    if (alt) { alt.t.forEach(([k, v]) => tarife.set(k, v)); gesehen(); }
    if (alt && Date.now() - alt.zeit < TARIF_FRISCH) return;
    const neu = (await alleSeiten('/tariffs?source_uid=' + q)).map(t => [t.original_id, leseTarif(t)]).filter(x => x[1]);
    neu.forEach(([k, v]) => tarife.set(k, v)); gesehen();
    try { localStorage.setItem(name, JSON.stringify({ zeit: Date.now(), t: neu })); } catch { /* Speicher voll: egal */ }
  }));
}

/* ---------- Ortssuche ---------- */
export async function sucheOrt(text, mitte, signal) {
  // Kartenmitte nur grob gerundet mitschicken, das reicht zum Sortieren
  const q = new URLSearchParams({ q: text, lang: 'de', limit: '6', lat: mitte.lat.toFixed(1), lon: mitte.lon.toFixed(1), bbox: '5.8,47.2,15.1,55.1' });
  const d = await (await fetch('https://photon.komoot.io/api/?' + q, { signal })).json();
  const da = new Set();
  return d.features.map(({ properties: p, geometry: g }) => {
    const strasse = [p.street, p.housenumber].filter(Boolean).join(' '), titel = p.name || strasse;
    return { titel, zusatz: [...new Set([p.name && strasse, p.postcode, p.district, p.city, p.state])].filter(x => x && x !== titel).slice(0, 3).join(', '), lon: g.coordinates[0], lat: g.coordinates[1], weit: ['city', 'state', 'county'].includes(p.type) };
  }).filter(o => { const k = o.titel + o.zusatz; return o.titel && !da.has(k) && da.add(k); });
}

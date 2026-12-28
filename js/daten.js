// Reine Umrechnung der Rohdaten (OCPI 3.0) in das, was die App anzeigt. Kein Netzwerk, keine Oberfläche.

/* Preise der eigenen Ladekarte. Quelle: ladeverbundplus.de/laden, gültig ab 1. September 2026.
   DC-Säulen bis 50 kW rechnet der Verbund nach dem AC-Preis ab. Blockiergebühr AC entfällt 20–8 Uhr. */
export const KARTE = {
  standard: { name: 'LadeVerbundPlus-Tarif', ac: 0.55, dc: 0.68 },
  partner: { name: 'Partner-Tarif', ac: 0.44, dc: 0.52, roamingAc: 0.65, roamingDc: 0.75 },
  stand: '1. September 2026',
  blockAc: { proMin: 0.10, abMin: 240 },
  blockDc: { proMin: 0.10, abMin: 60 },
};

/* Preisstufen € bis €€€ in €/kWh, Startgebühr auf 30 kWh umgelegt: ab dem ersten Wert €€, ab dem zweiten €€€ (teuer).
   Abgeleitet aus den gemeldeten Preisen in Berlin und Nürnberg, Dezember 2026. */
export const STUFEN = { ac: [0.5, 0.65], dc: [0.6, 0.85] };
export function preisStufe(p) {
  if (p?.min == null) return 0;
  const k = cent(p.min + (p.start || 0) / 30), [mittel, teuer] = STUFEN[p.dc ? 'dc' : 'ac'];
  return k >= teuer ? 3 : k >= mittel ? 2 : 1;
}

/* Eigene Säulen des Verbunds: DE*LVP, Mainova meldet unter DE*MNV. */
const VERBUND = /^DE(LVP|MNV)/;
/* Fremde Betreiber, deren Säulen die LVPlus-App in Schwerin zeigt (Dezember 2026). Eine amtliche Liste gibt es nicht,
   deshalb heißt es in der App „vermutlich“. Laut Verbund gilt die Karte dort nur mit Partner-Tarif. */
const ROAMING = /^(wemag|contipark|servipark|qwello)\b/i;

const PARKHAUS = /parkhaus(?!str)|parkgarage|tiefgarage|parkdeck|q-?park\b|contipark|apcoa/i;

const STATUS = {
  AVAILABLE: 'frei',
  CHARGING: 'belegt', BLOCKED: 'belegt', RESERVED: 'belegt',
  OUTOFORDER: 'defekt', INOPERATIVE: 'defekt',
};
const STECKER = {
  IEC_62196_T2: 'typ2', IEC_62196_T2_COMBO: 'ccs', CHADEMO: 'chademo', DOMESTIC_F: 'schuko', IEC_62196_T1: 'typ1',
};
export const STECKER_NAME = { typ2: 'Typ 2', ccs: 'CCS', chademo: 'CHAdeMO', schuko: 'Schuko', typ1: 'Typ 1', andere: 'Anderer Stecker' };

export const REGISTER = 'bnetza_api'; // Bundesnetzagentur: alle gemeldeten Säulen, aber ohne Live-Status

const cent = x => Math.round(x * 100) / 100;

/* Ein Tarif besteht aus Bausteinen. Manche Betreiber melden netto, dann kommt die Mehrwertsteuer dazu.
   TIME-Preise gelten pro Stunde; mit min_duration (Sekunden) sind sie eine Blockiergebühr. */
export function leseTarif(t) {
  const kwh = [], minute = [], block = [];
  let start = 0;
  for (const el of t.elements || []) for (const p of el.price_components || []) {
    if (!(p.price > 0)) continue;
    const netto = p.tax_included === false || (p.tax_included == null && t.tax_included === 'NO');
    let satz = parseFloat(p.taxes?.find(x => x.name === 'VAT')?.percentage ?? 19);
    if (satz > 0 && satz < 1) satz *= 100;
    const preis = p.price * (netto ? 1 + satz / 100 : 1);
    const ab = el.restrictions?.min_duration || 0;
    if (p.type === 'ENERGY') kwh.push(cent(preis));
    else if (p.type === 'FLAT') start = Math.max(start, cent(preis));
    else if (p.type === 'TIME' || p.type === 'PARKING_TIME') (ab >= 60 ? block : minute).push({ proMin: preis / 60, abMin: Math.round(ab / 60) });
  }
  if (!kwh.length && !minute.length && !start) return null;
  block.sort((a, b) => a.abMin - b.abMin);
  return {
    min: kwh.length ? Math.min(...kwh) : null, max: kwh.length ? Math.max(...kwh) : null,
    start, block: block[0] || null, proMin: minute.length ? Math.max(...minute.map(m => m.proMin)) : 0,
  };
}

const evseKennung = id => (id || '').replace(/[^a-z0-9]/gi, '').toUpperCase();

export function leseStation(l) {
  const punkte = [], koennen = new Set();
  for (const saeule of l.charging_pool || []) {
    (saeule.capabilities || []).forEach(c => koennen.add(c));
    for (const e of saeule.evses || []) {
      if (e.status === 'REMOVED' || e.status === 'PLANNED') continue;
      (e.capabilities || []).forEach(c => koennen.add(c));
      const c = e.connectors || [];
      punkte.push({
        id: e.uid, evse: evseKennung(e.evse_id),
        status: STATUS[e.status] || 'unbekannt', seit: e.status_last_updated || null,
        stecker: [...new Set(c.map(x => STECKER[x.standard] || 'andere'))],
        kw: Math.round(Math.max(0, ...c.map(x => x.max_electric_power || 0)) / 1000),
        dc: c.some(x => x.power_type === 'DC'),
        tarife: [...new Set(c.flatMap(x => x.tariff_ids || []))],
      });
    }
  }
  const k = l.coordinates || {}, betreiber = l.operator?.name || 'Unbekannter Betreiber';
  return {
    id: l.id, quelle: l.source, betreiber,
    adresse: l.address || l.name || 'Ladestation', ort: [l.postal_code, l.city].filter(Boolean).join(' '),
    lat: +(k.lat ?? k.latitude), lon: +(k.lon ?? k.longitude),
    verbund: punkte.some(p => VERBUND.test(p.evse)), roaming: ROAMING.test(betreiber),
    register: l.source === REGISTER,
    immerOffen: l.opening_times?.twentyfourseven ?? null,
    kontaktlos: koennen.has('CONTACTLESS_CARD_SUPPORT') || koennen.has('PED_TERMINAL'),
    kreditkarte: koennen.has('CREDIT_CARD_PAYABLE') || koennen.has('CHIP_CARD_SUPPORT') || koennen.has('DEBIT_CARD_PAYABLE'),
    paypal: /^Berliner Stadtwerke/i.test(betreiber), // laut berlinerstadtwerke.de: QR-Code, dann Kreditkarte oder PayPal
    parkhausName: PARKHAUS.test([l.name, l.address, betreiber].join(' ')),
    punkte,
  };
}

/* Dieselbe Säule kommt teils über mehrere Quellen. Die direkte Quelle gewinnt gegen den Sammelanbieter, beide gegen das Register.
   Das Register hat oft eigene Kennungen, dort zählt die Lage: bis 30 m, beim selben Betreiber bis 100 m. */
const firma = s => s.betreiber.toLowerCase().split(/[^a-zäöüß0-9]+/)[0];
const RASTER = { lat: 0.001, lon: 0.0017 }; // gut 110 m
export function ohneDoppelte(stationen) {
  const rang = s => (s.register ? 2 : s.quelle === 'datex2_ecomovement' ? 1 : 0), gesehen = new Set(), aus = [], live = new Map();
  const feld = (s, y = 0, x = 0) => `${Math.floor(s.lat / RASTER.lat) + y}_${Math.floor(s.lon / RASTER.lon) + x}`;
  const schonLive = s => [-1, 0, 1].some(y => [-1, 0, 1].some(x => (live.get(feld(s, y, x)) || []).some(l => entfernung(s, l) < (firma(s) === firma(l) ? 100 : 30))));
  for (const s of [...stationen].sort((a, b) => rang(a) - rang(b))) {
    if (s.register) { if (schonLive(s)) continue; }
    else live.set(feld(s), [...(live.get(feld(s)) || []), s]);
    const punkte = s.punkte.filter(p => !p.evse || !gesehen.has(p.evse));
    punkte.forEach(p => p.evse && gesehen.add(p.evse));
    if (punkte.length) aus.push(punkte.length === s.punkte.length ? s : { ...s, punkte });
  }
  return aus;
}

export function kartenPreis(s, p, tarif) {
  const k = KARTE[tarif];
  if (!s.verbund) {
    if (!s.roaming || !k.roamingAc) return null;
    const preis = p.dc ? k.roamingDc : k.roamingAc;
    return { min: preis, max: preis, start: 0, proMin: 0, block: p.dc ? null : KARTE.blockAc }; // AC-Blockiergebühr laut LVPlus-App bei Qwello, DC unbekannt
  }
  const wieDc = p.dc && p.kw > 50;
  const preis = wieDc ? k.dc : k.ac;
  return { min: preis, max: preis, start: 0, proMin: 0, block: wieDc ? KARTE.blockDc : KARTE.blockAc };
}
export const spontanPreis = (p, tarife) => p.tarife.map(id => tarife.get(id)).find(Boolean) || null;

/* Sicht auf eine Station unter den gewählten Filtern; null heißt: passt nicht. */
export function sicht(s, f, tarife, parkhaus = null) {
  if (f.ohneParkhaus && parkhaus) return null;
  const punkte = f.stecker.size ? s.punkte.filter(p => p.stecker.some(x => f.stecker.has(x))) : s.punkte;
  if (!punkte.length) return null;
  const spontan = s.kontaktlos || s.kreditkarte || s.paypal || punkte.some(p => p.tarife.length);
  const mitKarte = s.verbund || !!(s.roaming && KARTE[f.tarif].roamingAc);
  if (f.modus === 'karte' && !mitKarte) return null;
  if (f.modus === 'spontan' && !spontan) return null;
  const n = { frei: 0, belegt: 0, defekt: 0, unbekannt: 0 };
  punkte.forEach(p => n[p.status]++);
  if (f.nurFreie && !n.frei) return null;
  // Bei gleichem Preis zählt der Schnelllader: 0,79 € sind für DC üblich, für AC teuer.
  const guenstigster = liste => liste.filter(x => x?.min != null).sort((a, b) => a.min - b.min || !!b.dc - !!a.dc)[0] || null;
  const mitArt = (p, preis) => preis && { ...preis, dc: p.dc };
  const karte = guenstigster(punkte.map(p => mitArt(p, kartenPreis(s, p, f.tarif))));
  const adhoc = guenstigster(punkte.map(p => mitArt(p, spontanPreis(p, tarife))));
  const preis = f.modus === 'karte' ? karte : f.modus === 'spontan' ? adhoc : guenstigster([karte, adhoc]);
  const stufe = preisStufe(preis), teuer = stufe === 3;
  if (f.ohneTeure && teuer) return null;
  return { s, punkte, n, karte, adhoc, preis, stufe, teuer, parkhaus, spontan, mitKarte, kw: Math.max(...punkte.map(p => p.kw)) };
}

export function entfernung(a, b) {
  const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371000;
}
export const alsWeg = m => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: m < 9500 ? 1 : 0 })} km`);
export const alsZahl = x => x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const alsPreis = p => (p.min === p.max ? alsZahl(p.min) : `${alsZahl(p.min)}–${alsZahl(p.max)}`);

/* Kennt Apple die Station (Place ID), öffnet sich ihr eigener Eintrag. Sonst ein benannter Pin an der exakten Position:
   Ein Ziel nur aus Koordinaten oder Adresse zieht Apple auf die Hausnummer. */
export const appleLink = (s, ort) => `https://maps.apple.com/place?${new URLSearchParams(ort ? { 'place-id': ort }
  : { coordinate: `${s.lat.toFixed(6)},${s.lon.toFixed(6)}`, name: `Ladestation ${s.adresse} (${s.betreiber})` })}`;

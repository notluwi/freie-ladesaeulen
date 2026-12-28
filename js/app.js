import { KARTE, STUFEN, STECKER_NAME, sicht, ohneDoppelte, kartenPreis, spontanPreis, entfernung, alsWeg, alsZahl, alsPreis, preisStufe, appleLink } from './daten.js';
import { felderIn, ladeFelder, aktualisiere, ladeStation, alleStationen, istGeladen, standVon, tarife, ladeTarife, sucheOrt } from './api.js';
import { ringBild, ringSvg } from './ring.js';
import { parkhausVon, ladeParkhaeuser } from './parkhaus.js';
import { gleite } from './gleiten.js';

const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const breit = matchMedia('(min-width: 800px)'), dunkel = matchMedia('(prefers-color-scheme: dark)');
const NAH_GENUG = 10.4, MAX_FELDER = 24;

const merke = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privat: egal */ } };
const erinnere = (k, sonst) => { try { return JSON.parse(localStorage.getItem(k)) ?? sonst; } catch { return sonst; } };
const gemerkt = erinnere('filter', {});
const filter = {
  modus: ['alle', 'karte', 'spontan'].includes(gemerkt.modus) ? gemerkt.modus : 'alle',
  stecker: new Set(gemerkt.stecker || []), nurFreie: !!gemerkt.nurFreie, ohneTeure: !!gemerkt.ohneTeure, ohneParkhaus: !!gemerkt.ohneParkhaus,
  // Voreinstellung Partner-Tarif. Vor Fassung 2 stand hier „standard“, ohne dass es jemand gewählt hatte: einmal umstellen.
  tarif: gemerkt.fassung >= 2 && KARTE[gemerkt.tarif]?.name ? gemerkt.tarif : 'partner',
};
const SCHALTER = ['nurFreie', 'ohneTeure', 'ohneParkhaus'];
const SORTIERUNGEN = { nah: 'Nächste zuerst', guenstig: 'Günstigste zuerst', teuer: 'Teuerste zuerst' };
let sortierung = 'nah', ich = null, offen = null, sichten = new Map(), laedt = 0, ladefehler = false;

/* ---------- Karte ---------- */
const start = erinnere('ausschnitt', { center: [13.405, 52.52], zoom: 13 });
const stil = () => `https://tiles.openfreemap.org/styles/${dunkel.matches ? 'dark' : 'positron'}`;
const karte = new maplibregl.Map({ container: 'karte', style: stil(), ...start, attributionControl: false, dragRotate: false, pitchWithRotate: false, maxZoom: 18, minZoom: 5 });
karte.touchZoomRotate.disableRotation();
karte.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');

const summe = k => ['+', ['get', k]];
const leer = () => ({ type: 'FeatureCollection', features: [] });
let punkteJetzt = leer();

function ebenen() {
  if (karte.getSource('st')) return;
  for (const l of karte.getStyle().layers) // deutsche Ortsnamen
    if (l.type === 'symbol' && JSON.stringify(l.layout?.['text-field'] ?? '').includes('name')) karte.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:de'], ['get', 'name']]);
  const d = dunkel.matches ? 1 : 0;
  karte.addSource('st', { type: 'geojson', data: punkteJetzt, cluster: true, clusterRadius: 46, clusterMaxZoom: 14, clusterProperties: { frei: summe('frei'), belegt: summe('belegt'), defekt: summe('defekt'), unbekannt: summe('unbekannt'), verbund: ['min', ['get', 'verbund']], teuer: summe('teuer'), von: ['min', ['get', 'von']], bis: ['max', ['get', 'bis']] } });
  // Gruppen: Anteile auf 24 Stufen gerundet, damit wenige Bilder reichen
  const gesamt = ['+', ['get', 'frei'], ['get', 'belegt'], ['get', 'defekt'], ['get', 'unbekannt']];
  const stufe = k => ['case', ['==', ['get', k], 0], 0, ['max', 1, ['round', ['/', ['*', 24, ['get', k]], gesamt]]]];
  const zahl = ['case', ['all', ['==', ['get', 'frei'], 0], ['==', ['get', 'belegt'], 0], ['>', ['get', 'defekt'], 0]], '!', ['==', ['+', ['get', 'frei'], ['get', 'belegt'], ['get', 'defekt']], 0], '?', ['to-string', ['get', 'frei']]];
  const schrift = ['Noto Sans Bold'], hell = d ? '#f3f3f5' : '#17171a';
  karte.addLayer({
    id: 'gruppen', type: 'symbol', source: 'st', filter: ['has', 'point_count'],
    layout: { 'icon-image': ['concat', 'g_', ['get', 'verbund'], '_', d, '_', stufe('frei'), '_', stufe('belegt'), '_', stufe('defekt'), '_', stufe('unbekannt'), '_0_', ['case', ['>=', ['*', 2, ['get', 'teuer']], ['get', 'point_count']], 1, 0]], 'icon-allow-overlap': true, 'icon-padding': 0, 'text-field': zahl, 'text-font': schrift, 'text-size': 15, 'text-allow-overlap': true, 'text-offset': [0, .05] },
    paint: { 'text-color': hell },
  });
  karte.addLayer({
    id: 'stationen', type: 'symbol', source: 'st', filter: ['!', ['has', 'point_count']],
    layout: { 'icon-image': ['concat', 's_', ['get', 'verbund'], '_', d, '_', ['get', 'frei'], '_', ['get', 'belegt'], '_', ['get', 'defekt'], '_', ['get', 'unbekannt'], '_', ['get', 'parkhaus'], '_', ['get', 'teuer']], 'icon-allow-overlap': true, 'icon-padding': 0, 'text-field': zahl, 'text-font': schrift, 'text-size': 13, 'text-allow-overlap': true, 'text-offset': [0, .05], 'symbol-sort-key': ['get', 'frei'] },
    paint: { 'text-color': hell },
  });
  // Preise stehen als ruhige Kartenschrift unter dem Marker und weichen Nachbarn aus; bei Platzmangel gewinnt der teurere.
  const zahlDe = x => ['number-format', x, { locale: 'de-DE', 'min-fraction-digits': 2, 'max-fraction-digits': 2 }];
  const gruppe = ['has', 'point_count'];
  const preise = (id, filter, text, weg, minzoom) => karte.addLayer({
    id, type: 'symbol', source: 'st', minzoom, filter: ['all', filter, ['>', ['get', 'bis'], 0]],
    layout: { 'text-field': text, 'text-font': schrift, 'text-size': 12, 'text-offset': [0, weg], 'symbol-sort-key': ['-', 0, ['get', 'bis']], 'text-padding': 0 },
    paint: { 'text-color': hell, 'text-halo-color': d ? '#0c0c0e' : '#f6f6f4', 'text-halo-width': 1.8, 'text-halo-blur': .4 },
  }, 'gruppen');
  preise('preise-gruppen', gruppe, ['case', ['==', ['get', 'von'], ['get', 'bis']], ['concat', zahlDe(['get', 'bis']), ' €'], ['concat', zahlDe(['get', 'von']), '–', zahlDe(['get', 'bis']), ' €']], 3.3, 13);
  preise('preise', ['!', gruppe], ['get', 'preis'], 2.8, 12.5);
}
const TIPPBAR = ['stationen', 'gruppen', 'preise', 'preise-gruppen'];
karte.on('styleimagemissing', ({ id }) => {
  if (karte.hasImage(id)) return;
  const m = /^([gs])_([01])_([01])_(\d+)_(\d+)_(\d+)_(\d+)_([01])_([01])$/.exec(id);
  if (!m) return;
  const [frei, belegt, defekt, unbekannt] = m.slice(4, 8).map(Number);
  const { bild, dichte } = ringBild({ frei, belegt, defekt, unbekannt }, { gross: m[1] === 'g', verbund: m[2] === '1', dunkel: m[3] === '1', parkhaus: m[8] === '1', teuer: m[9] === '1' });
  karte.addImage(id, bild, { pixelRatio: dichte });
});
karte.on('style.load', ebenen);
dunkel.addEventListener('change', () => karte.setStyle(stil(), { diff: false }));

karte.on('click', async e => {
  schliesseTreffer();
  const nah = [[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]];
  const da = TIPPBAR.filter(l => karte.getLayer(l));
  const f = da.length && karte.queryRenderedFeatures(nah, { layers: da })[0];
  if (!f) { if (offen) zeigeListe(); else if (!breit.matches) setzeBlatt('klein'); return; }
  if (f.properties.point_count) {
    const zoom = await karte.getSource('st').getClusterExpansionZoom(f.properties.cluster_id);
    karte.easeTo({ center: f.geometry.coordinates, zoom: Math.min(zoom + .4, 17), padding: rand(), duration: 450 });
  } else zeigeStation(f.properties.id, true);
});
for (const l of TIPPBAR) {
  karte.on('mouseenter', l, () => { karte.getCanvas().style.cursor = 'pointer'; });
  karte.on('mouseleave', l, () => { karte.getCanvas().style.cursor = ''; });
}

/* Der Teil der Karte, den Suchleiste und Blatt frei lassen. */
const rand = () => (breit.matches ? { top: 20, bottom: 20, left: 400, right: 20 } : { top: 120, bottom: Math.min(blattHoehe(), innerHeight * .6), left: 0, right: 0 });
function freieFlaeche() {
  const r = rand(), a = karte.unproject([r.left, r.top]), b = karte.unproject([innerWidth - r.right, innerHeight - r.bottom]);
  return { west: a.lng, nord: a.lat, ost: b.lng, sued: b.lat };
}
function mitte() { const f = freieFlaeche(); return { lat: (f.sued + f.nord) / 2, lon: (f.west + f.ost) / 2 }; }
const sichtbareFelder = () => felderIn(freieFlaeche());

/* ---------- Laden ---------- */
async function laden() {
  merke('ausschnitt', { center: karte.getCenter().toArray(), zoom: karte.getZoom() });
  const k = sichtbareFelder();
  if (karte.getZoom() < NAH_GENUG || k.length > MAX_FELDER) { zeichne(); return; }
  laedt++; ladefehler = false; zeichne();
  try { await ladeFelder(k, zeichneBald); } catch { ladefehler = true; }
  laedt--; zeichne();
}
let warteLaden; karte.on('moveend', () => { clearTimeout(warteLaden); warteLaden = setTimeout(laden, 250); });
// Quellenhinweis erst ausgeschrieben, dann als Info-Knopf
karte.once('load', () => {
  setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 4000);
});

async function frisch() {
  if (document.hidden || karte.getZoom() < NAH_GENUG) return;
  try { await aktualisiere(sichtbareFelder()); if (ladefehler) laden(); else zeichne(); if (offen) malStation(); } catch { /* nächster Versuch in einer Minute; der Stand zeigt das Alter */ }
}
setInterval(frisch, 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) frisch(); });

let bald; const zeichneBald = () => { bald ||= setTimeout(() => { bald = 0; zeichne(); if (offen) malStation(); }, 120); };

/* ---------- Übersicht ---------- */
const uhr = z => new Date(z).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const mehr = (n, ein, viele) => `${n} ${n === 1 ? ein : viele}`;

function zeichne() {
  sichten = new Map();
  for (const s of ohneDoppelte(alleStationen())) { const v = sicht(s, filter, tarife, parkhausVon(s)); if (v) sichten.set(s.id, v); }
  punkteJetzt = { type: 'FeatureCollection', features: [...sichten.values()].map(v => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [v.s.lon, v.s.lat] },
    properties: { id: v.s.id, ...v.n, verbund: v.mitKarte ? 1 : 0, parkhaus: v.parkhaus ? 1 : 0, teuer: v.teuer ? 1 : 0, von: v.preis?.min ?? 99, bis: v.preis?.min ?? 0, preis: v.preis ? (v.preis.min < v.preis.max ? 'ab ' : '') + alsZahl(v.preis.min) + ' €' : '' },
  })) };
  karte.getSource('st')?.setData(punkteJetzt);
  zeichneListe();
}

function zeichneListe() {
  const f = freieFlaeche(), k = sichtbareFelder(), zuWeit = karte.getZoom() < NAH_GENUG || k.length > MAX_FELDER;
  const von = ich && ich.lat > f.sued && ich.lat < f.nord && ich.lon > f.west && ich.lon < f.ost ? ich : mitte();
  const da = [...sichten.values()].filter(({ s }) => s.lat > f.sued && s.lat < f.nord && s.lon > f.west && s.lon < f.ost);
  da.forEach(v => { v.weg = entfernung(von, v.s); });
  const kosten = (v, ohne) => (v.preis ? v.preis.min + v.preis.start / 30 : ohne);
  da.sort({
    nah: (a, b) => a.weg - b.weg,
    guenstig: (a, b) => kosten(a, 9) - kosten(b, 9) || a.weg - b.weg,
    teuer: (a, b) => kosten(b, 0) - kosten(a, 0) || a.weg - b.weg,
  }[sortierung]);
  const frei = da.reduce((n, v) => n + v.n.frei, 0), fehlt = k.some(x => !istGeladen(x));

  meldung(zuWeit ? 'Für Live-Daten näher heranzoomen' : ladefehler ? 'Live-Daten nicht erreichbar' : '', !zuWeit && ladefehler);
  const skelett = !da.length && fehlt && !ladefehler && !zuWeit;
  $('#titel').textContent = zuWeit ? 'Ladestationen' : skelett ? 'Suche Ladestationen' : !da.length ? (ladefehler ? 'Keine Verbindung' : 'Keine Station gefunden') : !frei ? (da.some(v => v.n.unbekannt) ? 'Kein freier Platz gemeldet' : 'Gerade nichts frei') : `${mehr(frei, 'Platz', 'Plätze')} frei`;
  $('#untertitel').textContent = zuWeit ? 'Zoome auf eine Stadt oder suche einen Ort' : skelett ? 'Live-Status wird geladen' : ladefehler && !da.length ? 'Live-Daten fehlen für diesen Ausschnitt' : `${mehr(da.length, 'Station', 'Stationen')} im Kartenausschnitt${laedt && fehlt ? ', lädt weiter' : ''}`;
  const stand = standVon(k);
  $('#stand').textContent = stand && !zuWeit ? `Stand ${uhr(stand)} Uhr` : '';
  $('#sortierung').hidden = !da.length;

  if (skelett) { $('#liste').innerHTML = '<li class="platz"><i></i><i></i></li>'.repeat(5); return; }
  if (!da.length) {
    const gefiltert = filter.modus !== 'alle' || filter.stecker.size || SCHALTER.some(k => filter[k]);
    $('#liste').innerHTML = zuWeit ? '' : `<li class="leer">${ringSvg({ frei: 0, belegt: 0, defekt: 0, unbekannt: 4 }, 64, 9)}<p>${ladefehler ? 'Die Stationen konnten nicht geladen werden.' : filter.modus === 'karte' ? (filter.tarif === 'partner' ? 'Hier ist keine Säule bekannt, an der deine Karte gilt.' : 'Hier gibt es keine Säule von Ladeverbund+. Mit dem Partner-Tarif gilt die Karte auch bei anderen Betreibern. Den Tarif stellst du oben neben der Suche ein.') : 'Hier passt keine Station.'}</p>${gefiltert && !ladefehler ? '<button class="zweit" data-alles>Alle Stationen zeigen</button>' : ''}</li>`;
    return;
  }
  $('#liste').innerHTML = da.slice(0, 40).map(v => `<li><button data-id="${esc(v.s.id)}">
    ${zahlring(v, 44, 11)}
    <span class="zeile"><strong>${esc(v.s.adresse)}</strong><span>${v.parkhaus ? PSCHILD : ''}${euro(v.stufe)}${alsWeg(v.weg)}, ${v.kw} kW, ${esc(v.s.betreiber)}</span></span>
    <span class="betrag">${v.preis ? `<b>${v.preis.min < v.preis.max ? 'ab ' : ''}${alsZahl(v.preis.min)} €</b><small>${v.preis !== v.karte ? 'ohne Karte' : v.s.verbund ? 'mit Karte' : 'mit Roaming'}</small>${v.preis.start ? `<small>+ ${alsZahl(v.preis.start)} € Start</small>` : ''}` : '<small>Preis fehlt</small>'}</span>
  </button></li>`).join('');
}
/* € bis €€€ wie bei Restaurants: gefüllte Zeichen zeigen die Preisstufe */
const euro = n => (n ? `<span class="euro" role="img" aria-label="${['günstig', 'mittlerer Preis', 'teuer'][n - 1]}">${'€'.repeat(n)}<i>${'€'.repeat(3 - n)}</i></span>` : '');
const PSCHILD = '<i class="pschild" role="img" aria-label="Im Parkhaus">P</i>';
const satz = n => (n.frei ? `${n.frei} frei` : n.belegt ? 'belegt' : n.defekt ? 'defekt' : 'Status unbekannt');
const zahlring = (v, g, d) => `<span class="zahlring" role="img" aria-label="${satz(v.n)}${v.s.verbund ? ', Ladeverbund+' : v.mitKarte ? ', Karte gilt vermutlich' : ''}">${ringSvg(v.n, g, d)}<b>${v.n.frei || v.n.belegt ? v.n.frei : v.n.defekt ? '!' : '?'}</b>${v.mitKarte ? `<i class="kartenmarke">${icon('karte')}</i>` : ''}</span>`;

$('#liste').addEventListener('click', e => {
  if (e.target.closest('[data-alles]')) { filter.modus = 'alle'; filter.stecker.clear(); SCHALTER.forEach(k => { filter[k] = false; }); filterZeigen(); zeichne(); return; }
  const b = e.target.closest('[data-id]'); if (b) zeigeStation(b.dataset.id);
});
$('#sortierung').addEventListener('click', e => { const folge = Object.keys(SORTIERUNGEN); sortierung = folge[(folge.indexOf(sortierung) + 1) % folge.length]; e.target.textContent = SORTIERUNGEN[sortierung]; zeichneListe(); });

function meldung(text, knopf) { const m = $('#meldung'); m.hidden = !text; m.firstElementChild.textContent = text; m.lastElementChild.hidden = !knopf; }
$('#meldung button').addEventListener('click', laden);
let hinweisZeit; function hinweis(text) { meldung(text); clearTimeout(hinweisZeit); hinweisZeit = setTimeout(zeichneListe, 5000); }

/* ---------- Station ---------- */
let zuletzt = null, vorher = null; // vorher: Kartenansicht, zu der „Zurück“ führt
async function zeigeStation(id, vonKarte) {
  if (!offen) vorher = { center: karte.getCenter(), zoom: karte.getZoom(), padding: karte.getPadding() };
  offen = id; zuletzt = vonKarte ? null : id;
  if (!malStation()) return zeigeListe();
  $('#uebersicht').hidden = true; $('#detail').hidden = false; $('#detail .rolle').scrollTop = 0;
  setzeBlatt('mittel'); $('#detail .knopf').focus({ preventScroll: true });
  const { s } = sichten.get(id);
  karte.easeTo({ center: [s.lon, s.lat], zoom: Math.max(karte.getZoom(), 15.2), padding: rand(), duration: 500 });
  try { await ladeStation(id); if (offen === id) { zeichne(); malStation(); } } catch { /* der letzte Stand bleibt sichtbar */ }
}
function zeigeListe() {
  offen = null; $('#detail').hidden = true; $('#uebersicht').hidden = false;
  if (zuletzt) $(`#liste [data-id="${CSS.escape(zuletzt)}"]`)?.focus({ preventScroll: true });
}

const gebuehr = b => `${alsZahl(b.proMin)} € je Minute ab ${b.abMin % 60 ? b.abMin + ' Minuten' : b.abMin / 60 + (b.abMin === 60 ? ' Stunde' : ' Stunden')}`;
function preisBlock(titel, zeichen, preise, punkte, tipp, stufe) {
  const da = preise.map((p, i) => p?.min != null && { ...p, dc: punkte[i].dc }).filter(Boolean);
  if (!da.length) return `<div><h3>${zeichen}${titel}</h3><p class="fehlt">Nicht gemeldet</p><p>Preis an der Säule prüfen</p></div>`;
  const spanne = l => ({ min: Math.min(...l.map(p => p.min)), max: Math.max(...l.map(p => p.max)) });
  const alle = spanne(da), arten = [['AC', da.filter(p => !p.dc)], ['DC', da.filter(p => p.dc)]].filter(a => a[1].length);
  const start = Math.max(...da.map(p => p.start)), zeit = Math.max(...da.map(p => p.proMin));
  const zahlen = alle.min < alle.max && arten.length > 1
    ? arten.map(([n, l]) => `<p class="gross zwei"><small>${n}</small>${alsPreis(spanne(l))}<small>€/kWh</small></p>`).join('')
    : `<p class="gross${alle.min < alle.max ? ' lang' : ''}">${alsPreis(alle)}<small>€/kWh</small></p>`;
  return `<div><h3>${zeichen}${titel}</h3>${zahlen}<p>${euro(stufe)}</p>
    ${tipp ? `<p class="tipp">${tipp}</p>` : ''}${start ? `<p>plus ${alsZahl(start)} € je Ladevorgang</p>` : ''}${zeit ? `<p>plus ${alsZahl(zeit)} € je Minute</p>` : ''}</div>`;
}

function malStation() {
  // Auch wenn die Station inzwischen nicht mehr zum Filter passt (z. B. gerade belegt), bleibt sie offen.
  let v = sichten.get(offen);
  if (!v) { const s = alleStationen().find(x => x.id === offen); v = s && sicht(s, { ...filter, modus: 'alle', nurFreie: false, ohneTeure: false, ohneParkhaus: false, stecker: new Set() }, tarife, parkhausVon(s)); if (v) sichten.set(offen, v); }
  if (!v) return false;
  const { s, n } = v, punkte = s.punkte, gesamt = v.punkte.length;
  const mitKarte = punkte.map(p => kartenPreis(s, p, filter.tarif)), ohne = punkte.map(p => spontanPreis(p, tarife));
  const a = v.karte?.min, b = v.adhoc?.min, diff = a != null && b != null ? Math.round((b - a) * 100) : 0;
  const cent = x => `${mehr(Math.abs(x), 'Cent', 'Cent')} günstiger`;
  const bloecke = [];
  if (v.mitKarte) bloecke.push(preisBlock(s.verbund ? 'Mit deiner Karte' : 'Mit Karte, vermutlich', icon('karte'), mitKarte, punkte, diff > 0 && cent(diff), preisStufe(v.karte)));
  if (v.spontan || !s.verbund) bloecke.push(preisBlock('Ohne Karte', '', ohne, punkte, diff < 0 && cent(diff), preisStufe(v.adhoc)));

  const zahlung = [s.kontaktlos && 'Kontaktlos am Terminal, auch mit Apple Pay', s.paypal ? 'QR-Code an der Säule scannen, dann Kreditkarte oder PayPal' : s.kreditkarte && 'Kreditkarte'].filter(Boolean);
  const block = l => [...new Set(l.filter(p => p?.block).map(p => gebuehr(p.block)))].join('; ');
  const bk = v.mitKarte && block(mitKarte), bo = block(ohne), roaming = !s.verbund && filter.tarif === 'partner', preisDort = alsZahl(punkte.some(p => p.dc) ? KARTE.partner.roamingDc : KARTE.partner.roamingAc);
  const roh = gesamt < s.punkte.length ? ' passend zum Filter' : '';
  const titel = n.frei ? `${n.frei} von ${gesamt} frei` : n.belegt ? 'Alles belegt' : n.defekt === gesamt ? 'Defekt' : n.defekt ? 'Nichts frei' : 'Status unbekannt';
  const neben = [n.frei && n.belegt && `${n.belegt} belegt`, n.defekt && n.defekt < gesamt && `${n.defekt} defekt`].filter(Boolean).join(', ');
  const rollt = $('#detail .rolle')?.scrollTop || 0, fokus = $('#detail').contains(document.activeElement) && document.activeElement.className;

  $('#detail').innerHTML = `
    <div class="d-kopf" data-zieh><button class="knopf" aria-label="Zurück zur Liste">${icon('zurueck')}</button><div><h2>${esc(s.adresse)}</h2><p class="leise">${esc([s.betreiber, ich && alsWeg(entfernung(ich, s))].filter(Boolean).join(', '))}</p></div></div>
    <div class="rolle">
      <div class="lage">${zahlring(v, 84, 10)}<div><strong>${titel}</strong><span class="leise">${neben || (n.defekt === gesamt ? 'Hier kannst du gerade nicht laden' : `${mehr(gesamt, 'Ladepunkt', 'Ladepunkte')}${roh}`)}</span></div></div>
      <div class="preise">${bloecke.join('')}</div>
      ${v.parkhaus ? `<p class="parkhaus">${PSCHILD}<span><strong>Im Parkhaus</strong>${{ ja: 'Parken kostet hier laut OpenStreetMap extra.', nein: 'Parken ist hier laut OpenStreetMap kostenlos.' }[v.parkhaus.gebuehr] || 'Zum Laden können Parkgebühren dazukommen.'}</span></p>` : ''}
      <a class="route" href="${esc(appleLink(s, appleOrte[s.id]))}" target="_blank" rel="noopener">In Apple Karten öffnen</a>
      <h3>Ladepunkte</h3>
      <ul class="punkte">${punkte.map((p, i) => {
        const w = p.status === 'unbekannt' ? 'Unbekannt' : p.status[0].toUpperCase() + p.status.slice(1);
        const seit = p.seit && p.status !== 'unbekannt' ? alter(p.seit) : '';
        const einzel = punkte.some(q => q.dc !== p.dc || q.kw !== p.kw) && (mitKarte[i] || ohne[i]);
        const zeichen = p.stecker.includes('ccs') ? 'ccs' : p.stecker.includes('typ2') ? 'typ2' : 'stecker';
        return `<li>${icon(zeichen)}<div><span>${p.stecker.map(x => STECKER_NAME[x]).join(' und ') || 'Stecker unbekannt'}${p.kw ? `, ${p.kw} kW` : ''}</span>${einzel?.min != null ? `<small>${alsPreis(einzel)} €/kWh ${mitKarte[i] ? 'mit Karte' : 'ohne Karte'}</small>` : ''}</div><div><span class="st ${p.status}">${w}</span>${seit ? `<small>${seit}</small>` : ''}</div></li>`;
      }).join('')}</ul>
      <h3>Gut zu wissen</h3>
      <dl class="angaben">
        ${v.spontan ? `<dt>Ohne Karte</dt><dd>${zahlung.join('<br>') || 'Zahlart nicht gemeldet, meist QR-Code an der Säule'}</dd>` : ''}
        ${bk ? `<dt>Blockiergebühr mit Karte</dt><dd>${bk}${bk.includes('ab 4 Stunden') ? ', nicht von 20 bis 8 Uhr' : ''}</dd>` : ''}
        ${bo ? `<dt>Blockiergebühr${s.verbund ? ' ohne Karte' : ''}</dt><dd>${bo}</dd>` : ''}
        ${roaming ? `<dt>Partner-Tarif</dt><dd>${s.roaming ? 'Säulen dieses Betreibers stehen in der LVPlus-App. Prüfe dort vor dem Laden, ob diese dabei ist und was sie kostet.' : `${preisDort} €/kWh, falls die Säule am Roaming teilnimmt. Das melden die Betreiber nicht, prüfe es in der LVPlus-App.`}</dd>` : ''}
        ${s.immerOffen ? '<dt>Geöffnet</dt><dd>Rund um die Uhr</dd>' : ''}
        <dt>Adresse</dt><dd>${esc(s.adresse)}<br>${esc(s.ort)}</dd>
      </dl>
      <p class="fuss leise">${s.register ? 'Eintrag aus dem Register der Bundesnetzagentur. Ob die Säule frei ist, fehlt in unserer Datenquelle.' : 'Status und Preise wie vom Betreiber gemeldet.'} Es gilt der Preis an der Säule.</p>
    </div>`;
  $('#detail .rolle').scrollTop = rollt;
  if (fokus) $(`#detail .${fokus.split(' ')[0]}`)?.focus({ preventScroll: true });
  return true;
}
function alter(zeit) {
  const min = Math.round((Date.now() - new Date(zeit)) / 60e3);
  return min < 1 ? 'gerade eben' : min < 60 ? `seit ${min} Min.` : min < 1440 ? `seit ${Math.floor(min / 60)} Std.` : `seit ${mehr(Math.floor(min / 1440), 'Tag', 'Tagen')}`;
}
$('#detail').addEventListener('click', e => {
  if (!e.target.closest('.knopf')) return;
  zeigeListe(); if (vorher) karte.easeTo({ ...vorher, duration: 450 });
});

/* ---------- Blatt ziehen ---------- */
const blatt = $('#blatt');
let stufe = 'mittel', ab = 0;
const kopfHoehe = 132;
const stufen = () => { const h = blatt.offsetHeight; return { klein: h - kopfHoehe - parseFloat(getComputedStyle(blatt).getPropertyValue('--unten')) || h - kopfHoehe, mittel: Math.max(0, h - Math.max(330, innerHeight * .46)), gross: 0 }; };
const blattHoehe = () => (breit.matches ? 0 : blatt.offsetHeight - ab);
function legeBlatt(px) {
  ab = px; blatt.style.setProperty('--ab', px + 'px'); blatt.style.setProperty('--verdeckt', px + 'px');
  $('#standort').style.setProperty('--sichtbar', blatt.offsetHeight - px + 'px');
  $('#standort').style.opacity = px < 60 && !breit.matches ? 0 : 1; $('#standort').inert = px < 60 && !breit.matches;
}
function setzeBlatt(s) { stufe = s; if (breit.matches) { blatt.style.setProperty('--verdeckt', '0px'); $('#standort').style.opacity = 1; $('#standort').inert = false; return; } legeBlatt(stufen()[s]); }
let zug = null;
blatt.addEventListener('pointerdown', e => {
  if (breit.matches || !e.target.closest('#griff, [data-zieh]') || e.target.closest('.knopf')) return;
  zug = { y: e.clientY, ab, zeit: e.timeStamp, letzte: e.clientY, tempo: 0, weit: false };
  blatt.setPointerCapture(e.pointerId); blatt.classList.add('zieht');
});
blatt.addEventListener('pointermove', e => {
  if (!zug) return;
  const dt = e.timeStamp - zug.zeit; if (dt > 0) zug.tempo = (e.clientY - zug.letzte) / dt;
  zug.zeit = e.timeStamp; zug.letzte = e.clientY; if (Math.abs(e.clientY - zug.y) > 5) zug.weit = true;
  legeBlatt(Math.min(stufen().klein, Math.max(0, zug.ab + e.clientY - zug.y)));
});
const loslassen = () => {
  if (!zug) return;
  const z = zug, st = stufen(); zug = null; blatt.classList.remove('zieht');
  if (!z.weit) return setzeBlatt(stufe === 'gross' ? 'mittel' : stufe === 'mittel' ? 'gross' : 'mittel');
  const ziel = ab + z.tempo * 180;
  setzeBlatt(Object.keys(st).sort((a, b) => Math.abs(st[a] - ziel) - Math.abs(st[b] - ziel))[0]); zeichneListe();
};
blatt.addEventListener('pointerup', loslassen); blatt.addEventListener('pointercancel', loslassen);
$('#griff button').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setzeBlatt(stufe === 'gross' ? 'mittel' : 'gross'); } });
addEventListener('resize', () => { setzeBlatt(stufe); filterZeigen(true); });

/* ---------- Filter ---------- */
function waehle(leiste, wert, sofort) {
  const knoepfe = [...leiste.querySelectorAll('button')];
  knoepfe.forEach(b => { const an = b.dataset.wert === wert; b.setAttribute('aria-checked', an); b.tabIndex = an ? 0 : -1; });
  gleite(leiste, leiste.querySelector('.marke'), knoepfe.find(b => b.dataset.wert === wert), sofort);
}
function filterZeigen(sofort) {
  waehle($('#modus'), filter.modus, sofort);
  document.querySelectorAll('[data-schalter]').forEach(b => b.setAttribute('aria-pressed', filter[b.dataset.schalter]));
  document.querySelectorAll('[data-stecker]').forEach(b => b.setAttribute('aria-pressed', filter.stecker.has(b.dataset.stecker)));
  const k = KARTE[filter.tarif];
  $('#tarif-text').textContent = `${alsZahl(k.ac)} €/kWh an AC-Säulen, ${alsZahl(k.dc)} €/kWh an DC-Säulen über 50 kW. ${filter.tarif === 'partner' ? `Außerhalb des Verbunds ${alsZahl(k.roamingAc)} € und ${alsZahl(k.roamingDc)} €. Gilt für Stromkunden der Partner-Stadtwerke mit Code in der App.` : 'Gilt nur an Säulen des Verbunds.'} Preise vom ${KARTE.stand}.`;
  merke('filter', { ...filter, fassung: 2, stecker: [...filter.stecker] });
}
function leisteVerbinden(leiste, setze) {
  leiste.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setze(b.dataset.wert); });
  leiste.addEventListener('keydown', e => {
    const r = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!r) return;
    const b = [...leiste.querySelectorAll('button')], n = b[(b.indexOf(document.activeElement) + r + b.length) % b.length];
    n.focus(); setze(n.dataset.wert);
  });
}
leisteVerbinden($('#modus'), w => { filter.modus = w; if (offen) zeigeListe(); filterZeigen(); zeichne(); });
leisteVerbinden($('#tarif'), w => { filter.tarif = w; waehle($('#tarif'), w); filterZeigen(); zeichne(); if (offen) malStation(); });
$('#filter').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.schalter) filter[b.dataset.schalter] = !filter[b.dataset.schalter];
  else if (!filter.stecker.delete(b.dataset.stecker)) filter.stecker.add(b.dataset.stecker);
  filterZeigen(); zeichne();
});

const dialog = $('#einstellungen');
$('#einstellungen-auf').addEventListener('click', () => { dialog.showModal(); waehle($('#tarif'), filter.tarif, true); });
dialog.addEventListener('click', e => { if (e.target === dialog || e.target.closest('[data-zu]')) dialog.close(); });
const muster = (n, verbund, text) => `<dt>${zahlring({ n: { frei: 0, belegt: 0, defekt: 0, unbekannt: 0, ...n }, mitKarte: verbund, s: { verbund } }, 44, 11)}</dt><dd>${text}</dd>`;
$('#legende').innerHTML = muster({ frei: 2, belegt: 1 }, false, 'Jedes Segment ist ein Ladepunkt: Grün ist frei, Grau ist belegt. Die Zahl zeigt die freien Plätze.')
  + muster({ frei: 1, belegt: 1 }, true, 'Kartensymbol: Deine Karte gilt. Mit Partner-Tarif auch an fremden Säulen, dort nur vermutlich.') + muster({ unbekannt: 2 }, false, 'Fragezeichen: Die Säule gibt es, aber ihr Live-Status fehlt in unserer Datenquelle.') + muster({ defekt: 2 }, false, 'Rot mit Ausrufezeichen: defekt oder außer Betrieb.')
  + `<dt>${euro(3)}</dt><dd>Teuer: ab ${alsZahl(STUFEN.ac[1])} € je kWh an AC-Säulen, ab ${alsZahl(STUFEN.dc[1])} € an DC-Säulen, Startgebühr eingerechnet. Auf der Karte steht nur diese Stufe am Marker, bei Gruppen, wenn mindestens die Hälfte teuer ist.</dd>`
  + `<dt>${euro(1)}</dt><dd>Günstig: unter ${alsZahl(STUFEN.ac[0])} € an AC-Säulen, unter ${alsZahl(STUFEN.dc[0])} € an DC-Säulen. Dazwischen stehen zwei Zeichen.</dd>`
  + `<dt>${PSCHILD}</dt><dd>Im Parkhaus, es können Parkgebühren dazukommen. Nicht jedes Parkhaus ist erfasst.</dd>`;

/* ---------- Suche ---------- */
const feld = $('#suchfeld'), treffer = $('#treffer');
let sucheZeit, sucheLauf, orte = [];
const schliesseTreffer = () => { treffer.hidden = true; };
async function suche() {
  sucheLauf?.abort(); const text = feld.value.trim();
  if (text.length < 3) { orte = []; return schliesseTreffer(); }
  const lauf = sucheLauf = new AbortController();
  try {
    orte = await sucheOrt(text, mitte(), lauf.signal);
    treffer.innerHTML = orte.map((o, i) => `<li><button type="button" data-i="${i}">${esc(o.titel)}<small>${esc(o.zusatz)}</small></button></li>`).join('') || '<li class="leise">Kein Ort gefunden. Prüfe die Schreibweise.</li>';
  } catch (e) { if (e.name === 'AbortError') return; orte = []; treffer.innerHTML = '<li class="leise">Die Ortssuche ist gerade nicht erreichbar.</li>'; }
  treffer.hidden = false;
}
function geheZu(o) {
  bewegt = true;
  schliesseTreffer(); feld.value = o.titel; feld.blur(); if (offen) zeigeListe(); setzeBlatt('mittel');
  karte.flyTo({ center: [o.lon, o.lat], zoom: o.weit ? 12.5 : 14.5, padding: rand(), duration: 1200 });
}
feld.addEventListener('input', () => { clearTimeout(sucheZeit); sucheZeit = setTimeout(suche, 300); });
feld.addEventListener('focus', () => { feld.select(); if (orte.length) treffer.hidden = false; });
$('#suche').addEventListener('submit', async e => { e.preventDefault(); clearTimeout(sucheZeit); await suche(); if (orte[0]) geheZu(orte[0]); });
$('#oben').addEventListener('keydown', e => { if (e.key === 'Escape') { schliesseTreffer(); feld.blur(); } });
treffer.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) geheZu(orte[b.dataset.i]); });

/* ---------- Standort ---------- */
let punktIch, bewegt = false;
karte.on('movestart', e => { if (e.originalEvent) bewegt = true; }); // von Hand verschoben: nicht mehr wegspringen
function zeigeMich({ coords: c }) {
  $('#standort').classList.add('an'); ich = { lat: c.latitude, lon: c.longitude };
  if (!punktIch) { const el = document.createElement('div'); el.className = 'ich'; punktIch = new maplibregl.Marker({ element: el }).setLngLat([ich.lon, ich.lat]).addTo(karte); }
  punktIch.setLngLat([ich.lon, ich.lat]);
}
const ortZiel = () => ({ center: [ich.lon, ich.lat], zoom: 14.2, padding: rand() });
function orteMich() {
  if (!isSecureContext || !navigator.geolocation) return hinweis('Der Standort braucht eine sichere Verbindung (https)');
  const b = $('#standort'); b.classList.add('sucht');
  navigator.geolocation.getCurrentPosition(p => {
    b.classList.remove('sucht'); zeigeMich(p);
    if (offen) zeigeListe();
    karte.flyTo({ ...ortZiel(), duration: 900 });
  }, f => { b.classList.remove('sucht'); hinweis(f.code === 1 ? 'Standort ist nicht freigegeben. Erlaube ihn in den iPhone-Einstellungen.' : 'Standort nicht gefunden'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60e3 });
}
$('#standort').addEventListener('click', orteMich);

/* Start am eigenen Standort: erst die schnelle, grobe Position, danach genauer nur der Punkt.
   Ohne Standort bleibt der letzte Ausschnitt, und zwar ohne Meldung. Wer schon sucht oder schiebt, wird nicht weggeholt. */
function starteHier() {
  bewegt = false;
  const b = $('#standort'), ohne = () => { b.classList.remove('sucht'); clearTimeout(warteLaden); laden(); };
  if (!isSecureContext || !navigator.geolocation) return ohne();
  b.classList.add('sucht'); clearTimeout(warteLaden); warteLaden = setTimeout(laden, 1500); // nicht erst den alten Ort laden
  navigator.geolocation.getCurrentPosition(p => {
    b.classList.remove('sucht'); zeigeMich(p);
    if (bewegt || offen || document.activeElement === feld) zeichne(); else karte.jumpTo(ortZiel());
    navigator.geolocation.getCurrentPosition(q => { zeigeMich(q); zeichne(); }, () => {}, { enableHighAccuracy: true, timeout: 15000 });
  }, ohne, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60e3 });
}
// iOS lässt die App im Hintergrund stehen: nach einer halben Stunde zählt das Öffnen wieder als Start
let seitWeg = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) seitWeg = Date.now();
  else if (seitWeg && Date.now() - seitWeg > 30 * 60e3) { if (offen) zeigeListe(); starteHier(); }
});

/* ---------- Start ---------- */
setzeBlatt('mittel'); filterZeigen(true); zeichne(); starteHier(); // wartet nicht auf das Kartenbild
document.fonts?.ready.then(() => filterZeigen(true));
let appleOrte = {};
fetch('daten/apple.json').then(a => a.json()).then(o => { appleOrte = o; if (offen) malStation(); }).catch(() => {}); // ohne Tabelle öffnet Apple einen Pin
ladeParkhaeuser().then(zeichneBald).catch(() => {}); // ohne die Umrisse zählt nur der Name
ladeTarife(zeichneBald).catch(() => hinweis('Preise konnten nicht vollständig geladen werden'));
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});

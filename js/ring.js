// Der Ladepunkt-Ring: ein Segment je echtem Ladepunkt. Grün = frei, grau = belegt, rot = defekt, Umriss = unbekannt.
const FARBE = {
  hell: { frei: '#1a7544', belegt: '#a9a9b1', defekt: '#c8372e', unbekannt: '#d9d9de', flaeche: '#ffffff', kern: '#17171a', schatten: 'rgba(20,20,30,.28)' },
  dunkel: { frei: '#6fcf97', belegt: '#73737d', defekt: '#ff7d73', unbekannt: '#3d3d44', flaeche: '#232327', kern: '#f3f3f5', schatten: 'rgba(0,0,0,.6)' },
};
const ORDNUNG = ['frei', 'belegt', 'defekt', 'unbekannt'];

function teile(n, einzeln = 12) {
  const summe = ORDNUNG.reduce((a, k) => a + n[k], 0);
  if (summe <= einzeln) return ORDNUNG.flatMap(k => Array(n[k]).fill([k, 1 / summe]));
  return ORDNUNG.filter(k => n[k]).map(k => [k, n[k] / summe]);
}

/* Bild für die Karte. */
export function ringBild(n, { gross, verbund, dunkel }) {
  const f = FARBE[dunkel ? 'dunkel' : 'hell'], q = 3, g = (gross ? 58 : 46), c = document.createElement('canvas');
  c.width = c.height = g * q;
  const x = c.getContext('2d'), m = g / 2, r = m - 6;
  x.scale(q, q);
  x.shadowColor = f.schatten; x.shadowBlur = 5 * q; x.shadowOffsetY = 1.5 * q;
  x.fillStyle = f.flaeche; x.beginPath(); x.arc(m, m, r + 2, 0, 7); x.fill();
  x.shadowColor = 'transparent';
  if (verbund) { x.fillStyle = f.kern; x.beginPath(); x.arc(m, m, r - 5, 0, 7); x.fill(); }
  const t = teile(n, gross ? 0 : 12), luecke = t.length > 1 ? .16 : 0;
  x.lineWidth = 4; let w = -Math.PI / 2;
  for (const [k, anteil] of t) {
    const l = anteil * Math.PI * 2;
    x.strokeStyle = f[k]; x.beginPath(); x.arc(m, m, r - 1, w + luecke / 2, w + Math.max(l - luecke / 2, luecke / 2 + .05)); x.stroke(); w += l;
  }
  return { bild: x.getImageData(0, 0, c.width, c.height), dichte: q };
}

/* Derselbe Ring als SVG für Liste und Details; Farben kommen aus dem Stylesheet. */
export function ringSvg(n, groesse, dicke) {
  const t = teile(n), r = 50 - dicke / 2, u = 2 * Math.PI * r, luecke = t.length > 1 ? Math.min(dicke * .55, u / t.length * .3) : 0;
  let w = 0;
  const b = t.map(([k, a]) => { const s = `<circle class="r-${k}" cx="50" cy="50" r="${r}" stroke-width="${dicke}" stroke-dasharray="${(a * u - luecke).toFixed(2)} ${u.toFixed(2)}" stroke-dashoffset="${(-w - luecke / 2).toFixed(2)}"/>`; w += a * u; return s; }).join('');
  return `<svg class="ring" width="${groesse}" height="${groesse}" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-90 50 50)">${b}</g></svg>`;
}

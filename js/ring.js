// Der Ladepunkt-Ring: ein Segment je echtem Ladepunkt. Grün = frei, grau = belegt, rot = defekt, Umriss = unbekannt.
const FARBE = {
  hell: { frei: '#1a7544', belegt: '#a9a9b1', defekt: '#c8372e', unbekannt: '#d9d9de', marke: 'rgba(255,255,255,.96)', rand: 'rgba(120,120,135,.35)', kern: '#17171a', schatten: 'rgba(20,20,30,.28)' },
  dunkel: { frei: '#6fcf97', belegt: '#73737d', defekt: '#ff7d73', unbekannt: '#3d3d44', marke: 'rgba(52,52,59,.97)', rand: 'rgba(255,255,255,.16)', kern: '#f3f3f5', schatten: 'rgba(0,0,0,.25)' },
};
const ORDNUNG = ['frei', 'belegt', 'defekt', 'unbekannt'];

function teile(n, einzeln = 12) {
  const summe = ORDNUNG.reduce((a, k) => a + n[k], 0);
  if (summe <= einzeln) return ORDNUNG.flatMap(k => Array(n[k]).fill([k, 1 / summe]));
  return ORDNUNG.filter(k => n[k]).map(k => [k, n[k] / summe]);
}

/* Glasscheibe: durchscheinende Füllung, Schatten nur außen, heller Rand oben, Lichtreflex. Die Karte scheint durch. */
function glas(x, form, y0, y1, { oben, unten, schatten, kante }) {
  x.save(); x.shadowColor = schatten; x.shadowBlur = 10; x.shadowOffsetY = 4; x.fillStyle = '#000'; x.beginPath(); form(); x.fill(); x.restore();
  x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); form(); x.fill(); x.restore();
  const v = x.createLinearGradient(0, y0, 0, y1); v.addColorStop(0, oben); v.addColorStop(1, unten);
  x.fillStyle = v; x.beginPath(); form(); x.fill();
  const k = x.createLinearGradient(0, y0, 0, y1); k.addColorStop(0, kante[0]); k.addColorStop(.5, kante[1]); k.addColorStop(1, kante[2]);
  x.strokeStyle = k; x.lineWidth = 1; x.beginPath(); form(); x.stroke();
}
const GLAS = {
  hell: { oben: 'rgba(255,255,255,.74)', unten: 'rgba(255,255,255,.36)', schatten: 'rgba(20,20,30,.34)', kante: ['rgba(255,255,255,1)', 'rgba(255,255,255,.5)', 'rgba(120,120,135,.35)'] },
  // Dunkel: flache, klare Scheibe mit feiner Kante. Glanz und Verlauf wirken auf Schwarz wie eine Kugel.
  dunkel: { oben: 'rgba(150,150,165,.2)', unten: 'rgba(150,150,165,.2)', schatten: 'rgba(0,0,0,.22)', kante: ['rgba(255,255,255,.2)', 'rgba(255,255,255,.13)', 'rgba(255,255,255,.1)'] },
};

/* Bild für die Karte. */
export function ringBild(n, { gross, verbund, dunkel, parkhaus, teuer }) {
  const f = FARBE[dunkel ? 'dunkel' : 'hell'], q = 3, g = (gross ? 62 : 50), c = document.createElement('canvas');
  c.width = c.height = g * q;
  const x = c.getContext('2d'), m = g / 2, r = m - 8;
  x.scale(q, q); x.lineCap = 'round';
  glas(x, () => x.arc(m, m, r + 2, 0, 7), m - r, m + r, GLAS[dunkel ? 'dunkel' : 'hell']);
  const kern = r - 5.5;
  if (!dunkel) {
    const l = x.createLinearGradient(0, m - kern, 0, m); // Lichtreflex in der oberen Hälfte
    l.addColorStop(0, 'rgba(255,255,255,.8)'); l.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = l; x.beginPath(); x.ellipse(m, m - kern * .42, kern * .8, kern * .5, 0, 0, 7); x.fill();
  }

  const t = teile(n, gross ? 0 : 12), rr = r - 1, luecke = t.length > 1 ? Math.min(.36, 6.4 / rr) : 0;
  let w = -Math.PI / 2;
  for (const [k, anteil] of t) {
    const bogen = anteil * Math.PI * 2, a = w + luecke / 2, e = w + Math.max(bogen - luecke / 2, luecke / 2 + .03);
    x.lineWidth = 4; x.strokeStyle = f[k]; x.beginPath(); x.arc(m, m, rr, a, e); x.stroke();
    if (!dunkel) { x.lineWidth = 1; x.strokeStyle = 'rgba(255,255,255,.5)'; x.beginPath(); x.arc(m, m, rr + .9, a, e); x.stroke(); } // Glanzkante
    w += bogen;
  }
  // Kleine Glasmarken am Rand, alle aus derselben Familie: Karte oben rechts, Parkhaus oben links, €€€ unten
  const marke = (px, py, b, h, eck) => {
    x.save(); x.shadowColor = f.schatten; x.shadowBlur = 5; x.shadowOffsetY = 2;
    x.fillStyle = f.marke; x.beginPath(); x.roundRect(px - b / 2, py - h / 2, b, h, eck); x.fill(); x.restore();
    x.strokeStyle = f.rand; x.lineWidth = .75; x.beginPath(); x.roundRect(px - b / 2, py - h / 2, b, h, eck); x.stroke();
  };
  const wort = (text, px, py, groesse) => { x.fillStyle = f.kern; x.font = `700 ${groesse}px "Helvetica Neue", Inter, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, px, py); };
  const s = r * .9; // weit genug außen, damit kein Ringsegment verschwindet
  if (verbund) {
    const px = m + s, py = m - s;
    marke(px, py, 16, 16, 8);
    x.strokeStyle = f.kern; x.lineWidth = 1.3; x.beginPath(); x.roundRect(px - 5, py - 3.5, 10, 7, 1.6); x.moveTo(px - 5, py - 1); x.lineTo(px + 5, py - 1); x.stroke();
  }
  if (parkhaus) { marke(m - s, m - s, 14.5, 14.5, 4.5); wort('P', m - s, m - s + .7, 10.5); }
  if (teuer) { marke(m, m + r, 25, 12.5, 6.25); wort('€€€', m, m + r + .6, 9); }
  return { bild: x.getImageData(0, 0, c.width, c.height), dichte: q };
}

/* Derselbe Ring als SVG für Liste und Details; Farben kommen aus dem Stylesheet. */
export function ringSvg(n, groesse, dicke) {
  const t = teile(n), r = 50 - dicke / 2, u = 2 * Math.PI * r, luecke = t.length > 1 ? Math.min(dicke * .55, u / t.length * .3) : 0;
  let w = 0;
  const b = t.map(([k, a]) => { const s = `<circle class="r-${k}" cx="50" cy="50" r="${r}" stroke-width="${dicke}" stroke-dasharray="${(a * u - luecke).toFixed(2)} ${u.toFixed(2)}" stroke-dashoffset="${(-w - luecke / 2).toFixed(2)}"/>`; w += a * u; return s; }).join('');
  return `<svg class="ring" width="${groesse}" height="${groesse}" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-90 50 50)">${b}</g></svg>`;
}

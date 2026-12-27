// Glas-Markierung, die zur gewählten Option gleitet. Die vordere Kante läuft voraus, kein Nachfedern.
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');
export function gleite(leiste, marke, ziel, sofort) {
  const l = ziel.offsetLeft, r = leiste.clientWidth - l - ziel.offsetWidth, rechts = l > (parseFloat(marke.style.left) || 0), e = 'cubic-bezier(.3,0,.1,1)';
  const vorn = '260ms ' + e, hinten = '420ms ' + e;
  marke.style.transition = sofort || ruhig.matches ? 'none' : `left ${rechts ? hinten : vorn}, right ${rechts ? vorn : hinten}`;
  marke.style.left = l + 'px'; marke.style.right = r + 'px';
}

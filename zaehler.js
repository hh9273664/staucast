// Besuchszähler: meldet den Aufruf an den eigenen Zähler (zaehler.staucast.de) und zeigt die Besuche unten im Bogen.
// Keine Cookies, nichts im Browser gespeichert. Gezählt wird nur auf staucast.de, nicht beim lokalen Testen.
(() => {
  const API = 'https://zaehler.staucast.de/hit.php';
  const live = /(^|\.)staucast\.de$/.test(location.hostname);
  const test = new URLSearchParams(location.search).has('zaehler');
  if (!live && !test) return;
  const f = location.pathname.split('/').pop().replace('.html', '');
  const page = { '': 'live', index: 'live' }[f] ?? f;
  let ref = '';
  try { const h = new URL(document.referrer).hostname; if (h && !/(^|\.)staucast\.(de|com)$/.test(h)) ref = h; } catch (e) {}
  const q = live ? `?p=${encodeURIComponent(page)}&r=${encodeURIComponent(ref)}` : '?nur=1';
  fetch(API + q, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then(r => r.ok ? r.json() : null).then(d => {
    if (!d || d.besuche == null) return;
    const el = document.querySelector('.legal');
    if (!el) return;
    const s = document.createElement('span');
    s.className = 'besuche';
    s.title = d.seit ? 'Besuche seit ' + new Date(d.seit).toLocaleDateString('de-DE') + ', ein Besucher zählt einmal pro Tag' : '';
    s.textContent = ' · ' + d.besuche.toLocaleString('de-DE') + (d.besuche === 1 ? ' Besuch' : ' Besuche');
    el.appendChild(s);
  }).catch(() => {});
})();

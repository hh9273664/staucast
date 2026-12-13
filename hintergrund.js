// Durchscheinender Hintergrund für Textseiten: Karte des gewählten Orts hinter dem Inhalt (wie auf der Startseite).
// Braucht leaflet.js, maplibre und basemap.js; der Inhalt (main) liegt als halb durchsichtiger Kasten darüber.
(() => {
  const css = document.createElement('style');
  css.textContent = `#bg{position:fixed;inset:0;z-index:0;pointer-events:none;opacity:.85}#bg .leaflet-control-container{display:none}
    body.glas main{position:relative;z-index:1;margin:16px auto;border:1px solid var(--line);border-radius:16px;
      background:light-dark(rgba(255,255,255,.66),rgba(14,17,22,.6));-webkit-backdrop-filter:blur(10px) saturate(1.2);backdrop-filter:blur(10px) saturate(1.2)}
    .bgq{position:fixed;right:6px;bottom:4px;z-index:1;font-size:11px;color:var(--mute)}.bgq a{color:inherit}
    @media(max-width:600px){body.glas main{margin:8px;border-radius:12px}.bgq{position:relative;text-align:center;padding:0 0 10px}}`;
  document.head.appendChild(css);
  const los = () => {
    if (!window.L || !window.HHBase) return;
    document.body.classList.add('glas');
    const bg = document.createElement('div'); bg.id = 'bg'; bg.setAttribute('aria-hidden', 'true'); document.body.prepend(bg);
    const q = document.createElement('p'); q.className = 'bgq';
    q.innerHTML = 'Karte: <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
    document.body.appendChild(q);
    let c = [51.2, 10.4], z = 6;
    try {
      const g = JSON.parse(localStorage.getItem('staucast.gebiet') || 'null');
      if (g?.m === 'hh') { c = [53.5511, 9.9937]; z = 12 } else if (g?.c) { c = g.c; z = 12 }
    } catch (e) {}
    const m = L.map(bg, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false }).setView(c, z);
    HHBase(m, { dark: matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' });
  };
  document.readyState === 'complete' ? los() : addEventListener('load', los);
})();

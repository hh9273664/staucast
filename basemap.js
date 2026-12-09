// Kartenhintergrund für alle Seiten: OpenFreeMap (frei nutzbare Vektorkarte, auch für öffentliche Seiten),
// gezeichnet mit MapLibre. Ohne WebGL fällt es auf die OpenStreetMap-Kacheln zurück.
//   HHBase(map, {dark})
window.HHBase = function (map, o = {}) {
  const dark = !!o.dark;
  const OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a>';
  const gl = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')) } catch (e) { return false } })();
  if (gl && L.maplibreGL) {
    return L.maplibreGL({
      // Hintergrund mit höchstens 1,25-facher Pixeldichte zeichnen: auf hochauflösenden Bildschirmen sonst
      // viermal so viele Pixel, das bremst eingebaute Grafikchips stark (Karte ruckelt). Fahrzeuge bleiben scharf.
      pixelRatio: Math.min(devicePixelRatio || 1, 1.25),
      style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`,
      attribution: `<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> · Daten ${OSM}`,
    }).addTo(map);
  }
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: dark ? 'tiles dark' : 'tiles', attribution: OSM }).addTo(map);
};

// Handy: Das Menü liegt unten über der Karte. Den Quellenhinweis der Karte darüber setzen, damit er nichts verdeckt.
(() => {
  const st = document.createElement('style');
  st.textContent = '@media(max-width:600px){.leaflet-bottom{bottom:var(--panelH,0px)}.leaflet-control-attribution{font-size:10px;line-height:1.3;background:rgba(14,17,22,.75)!important;color:#98a2ae}.leaflet-control-attribution a{color:#c9d0d8}}';
  document.head.appendChild(st);
  const go = () => {
    const p = document.querySelector('.panel');
    if (!p) return;
    const set = () => {
      const r = p.getBoundingClientRect();
      const unten = r.bottom >= innerHeight - 2 && r.width >= innerWidth * 0.8;
      document.documentElement.style.setProperty('--panelH', unten ? Math.round(innerHeight - r.top) + 'px' : '0px');
    };
    new ResizeObserver(set).observe(p);
    addEventListener('resize', set);
    set();
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go) : go();
})();

// Kartenhintergrund für alle Seiten: OpenFreeMap (frei nutzbare Vektorkarte, auch für öffentliche Seiten),
// gezeichnet mit MapLibre. Ohne WebGL fällt es auf die OpenStreetMap-Kacheln zurück.
//   HHBase(map, {dark})
window.HHBase = function (map, o = {}) {
  const dark = !!o.dark;
  const OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a>';
  const gl = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')) } catch (e) { return false } })();
  if (gl && L.maplibreGL) {
    const lay = L.maplibreGL({
      // Hintergrund mit höchstens 1,25-facher Pixeldichte zeichnen: auf hochauflösenden Bildschirmen sonst
      // viermal so viele Pixel, das bremst eingebaute Grafikchips stark (Karte ruckelt). Fahrzeuge bleiben scharf.
      pixelRatio: Math.min(devicePixelRatio || 1, 1.25),
      style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`,
      attribution: `<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> · Daten ${OSM}`,
    }).addTo(map);
    lay._abAn = false;
    return lay;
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

// Autobahnnetz deutlich einzeichnen (grün = keine Meldung), damit Staus sichtbar auf ihrer Autobahn liegen.
//   HHBase.autobahnNetz(layer, an)
window.HHBase.autobahnNetz = function (lay, an) {
  if (!lay || !lay.getMaplibreMap) return;
  lay._abAn = an;
  const m = lay.getMaplibreMap();
  if (!m) { clearTimeout(lay._abT); lay._abT = setTimeout(() => window.HHBase.autobahnNetz(lay, lay._abAn), 300); return }
  const setz = () => {
    if (!m.getLayer('sc-autobahn')) {
      const src = Object.keys(m.getStyle().sources).find(s => m.getStyle().sources[s].type === 'vector');
      if (!src) return;
      m.addLayer({ id: 'sc-autobahn', type: 'line', source: src, 'source-layer': 'transportation',
        filter: ['all', ['==', ['get', 'class'], 'motorway'], ['!=', ['get', 'ramp'], 1]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#2ea836', 'line-opacity': 0.75, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 10, 2.5, 14, 5] } });
    }
    m.setLayoutProperty('sc-autobahn', 'visibility', lay._abAn ? 'visible' : 'none');
  };
  if (m.isStyleLoaded()) setz(); else { m.once('idle', setz); m.once('styledata', () => setTimeout(setz, 0)) }
};

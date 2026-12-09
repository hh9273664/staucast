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

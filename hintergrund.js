// Durchscheinender Hintergrund für Textseiten: Karte des gewählten Orts hinter dem Inhalt (wie auf der Startseite).
// Lädt Leaflet, MapLibre und basemap.js selbst nach, falls die Seite sie nicht schon hat.
// Ort: <body data-bg="lat,lon"> oder das gewählte Gebiet (localStorage staucast.gebiet), sonst Deutschland.
(() => {
  const ORTE = {"augsburg":[48.365,10.886],"berlin":[52.526,13.37],"bremen":[53.084,8.814],"cottbus":[51.751,14.328],"dortmund":[51.518,7.459],"dresden":[51.04,13.733],"duesseldorf":[51.22,6.794],"erfurt":[50.972,11.038],"flensburg":[54.774,9.437],"frankfurt":[50.107,8.663],"freiburg":[47.997,7.841],"fulda":[50.555,9.684],"greifswald":[54.093,13.37],"goettingen":[51.537,9.926],"halle-saale":[51.477,11.987],"hamburg":[53.553,10.007],"hannover":[52.377,9.741],"hof":[50.308,11.925],"kassel":[51.318,9.489],"kempten":[47.712,10.316],"kiel":[54.315,10.132],"koblenz":[50.351,7.588],"koeln":[50.943,6.959],"leipzig":[51.346,12.382],"magdeburg":[52.13,11.627],"mannheim":[49.479,8.469],"muenchen":[48.14,11.558],"muenster":[51.957,7.636],"nuernberg":[49.446,11.083],"oldenburg":[53.144,8.223],"osnabrueck":[52.273,8.062],"passau":[48.574,13.451],"regensburg":[49.012,12.1],"rostock":[54.078,12.131],"saarbruecken":[49.241,6.991],"schwerin":[53.635,11.408],"stuttgart":[48.785,9.183],"trier":[49.757,6.652],"ulm":[48.399,9.983],"wuerzburg":[49.802,9.936]};
  const css = document.createElement('style');
  css.textContent = `#bg{position:fixed;inset:0;z-index:0;pointer-events:none}#bg .leaflet-control-container{display:none}
    body.glas{background:var(--bg)}
    body.glas main{position:relative;z-index:1;margin:16px auto;border:1px solid var(--line);border-radius:16px;
      background:light-dark(rgba(255,255,255,.64),rgba(14,17,22,.56));-webkit-backdrop-filter:blur(10px) saturate(1.2);backdrop-filter:blur(10px) saturate(1.2)}
    .bgq{position:fixed;right:6px;bottom:4px;z-index:1;font-size:11px;color:var(--mute)}.bgq a{color:inherit}
    @media(max-width:600px){body.glas main{margin:8px;border-radius:12px}.bgq{position:relative;text-align:center;padding:0 0 10px}}`;
  document.head.appendChild(css);
  const lade = (src, istCss) => new Promise((ok, nein) => {
    if (istCss) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = src; document.head.appendChild(l); return ok() }
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = nein; document.head.appendChild(s);
  });
  const los = async () => {
    if (matchMedia('(prefers-reduced-data: reduce)').matches) return;
    try {
      if (!window.L) { lade('/vendor/leaflet.css', 1); await lade('/vendor/leaflet.js') }
      if (!window.maplibregl) { lade('/vendor/maplibre-gl.css', 1); await lade('/vendor/maplibre-gl.js') }
      if (!L.maplibreGL) await lade('/vendor/leaflet-maplibre-gl.js');
      if (!window.HHBase) await lade('/basemap.js');
    } catch (e) { return }
    document.body.classList.add('glas');
    const bg = document.createElement('div'); bg.id = 'bg'; bg.setAttribute('aria-hidden', 'true'); document.body.prepend(bg);
    const q = document.createElement('p'); q.className = 'bgq';
    q.innerHTML = 'Karte: <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
    document.body.appendChild(q);
    let c = [51.2, 10.4], z = 6;
    const d = document.body.dataset.bg, pf = location.pathname.match(/^\/(?:stadt|wetter|unfaelle|baustellen)\/([a-z-]+)\//);
    if (d) { c = d.split(',').map(Number); z = 12 } else if (pf && ORTE[pf[1]]) { c = ORTE[pf[1]]; z = 12 } else try {
      const g = JSON.parse(localStorage.getItem('staucast.gebiet') || 'null');
      if (g?.m === 'hh') { c = [53.5511, 9.9937]; z = 12 } else if (g?.c) { c = g.c; z = 12 }
    } catch (e) {}
    const m = L.map(bg, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false }).setView(c, z);
    HHBase(m, { dark: matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' });
  };
  document.readyState === 'complete' ? los() : addEventListener('load', los);
})();

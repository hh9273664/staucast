// Baustellen in Hamburg als Leaflet-Ebene. Benutzt von index.html und heatmap.html.
// Quelle: Stadt Hamburg (api.hamburg.de, Datensatz "baustellen"). Liefert die Stadt-API zu wenig
// (sie ist zeitweise unvollständig), springt InfraNode ein, das dieselben Daten zwischenspeichert.
// const rw = HHRoadworks(map, {onCount:(n,source)=>{}, onError:(msg)=>{}}); rw.setOn(true)
window.HHRoadworks = function (map, o = {}) {
  const CITY = 'https://api.hamburg.de/datasets/v1/baustellen/collections/baustelle/items?f=json&limit=1000';
  const NODE = 'https://infranode.dev/api/v1/cities/hamburg/road-events';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const JUNK = /\btest\b|kopie:|asdf|bromium/i;   // Testeinträge, die im Datensatz stehen
  const day = s => { const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s || ''); return m ? new Date(+m[3], m[2] - 1, +m[1]) : null };
  const layer = L.layerGroup();
  let on = false, timer = null;

  function norm(list) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return list.filter(e => e.lat && e.lon && !JUNK.test(e.title) && !JUNK.test(e.org || ''))
      .filter(e => { const a = day(e.start), b = day(e.end); return (!a || a <= today) && (!b || b >= today) });
  }
  async function fromCity() {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 10e3);  // die Stadt-API hängt zeitweise
    const r = await fetch(CITY, { signal: c.signal }).finally(() => clearTimeout(t)); if (!r.ok) throw new Error('Stadt ' + r.status);
    const d = await r.json();
    return (d.features || []).filter(f => f.geometry?.type === 'Point').map(f => {
      const p = f.properties, c = f.geometry.coordinates;
      return { title: p.titel, org: p.organisation, reason: p.anlass, scope: p.umfang, start: p.baubeginn, end: p.bauende, lat: c[1], lon: c[0],
        oepnv: p.istoepnveingeschraenkt === 'True' ? p.oevnveinschraenkungen : null, detour: p.hatumleitungsbeschreibung === 'True' ? p.umleitungsbeschreibung : null,
        link: /^https?:\/\//.test(p.internetlink || '') ? p.internetlink : null, hot: p.isthotspot === 'True' };
    });
  }
  async function fromNode() {
    const r = await fetch(NODE); if (!r.ok) throw new Error('InfraNode ' + r.status);
    const d = await r.json();
    return (d.data?.payload?.events || []).map(e => ({ title: e.name, org: e.organisation, reason: e.reason, start: e.start, end: e.end, lat: e.lat, lon: e.lon }));
  }
  const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + ' …' : s };

  // aktuelle Baustellen als Liste, ohne Karte: beide Quellen gleichzeitig; die Stadt hat Vorrang,
  // wenn sie vollständig wirkt (mindestens 20 Baustellen)
  let cache = null;
  async function fetchList() {
    if (cache && Date.now() - cache.t < 10 * 60e3) return cache;
    const [city, node] = await Promise.allSettled([fromCity(), fromNode()]);
    const a = city.status === 'fulfilled' ? norm(city.value) : [], b = node.status === 'fulfilled' ? norm(node.value) : [];
    let list = a, source = 'Stadt Hamburg';
    if (a.length < 20 && b.length > a.length) { list = b; source = 'InfraNode (Zwischenspeicher der Stadtdaten)' }
    return cache = { list, source, t: Date.now() };
  }
  async function load() {
    if (!on) return;
    const { list, source } = await fetchList();
    if (!list.length) { o.onError && o.onError('Baustellen nicht erreichbar'); return }
    layer.clearLayers();
    for (const e of list) {
      L.marker([e.lat, e.lon], { icon: L.divIcon({ className: 'rw', html: `<span${e.hot ? ' class="hot"' : ''} aria-hidden="true"></span>`, iconSize: [18, 16], iconAnchor: [9, 8] }), title: e.title, keyboard: false })
        .bindPopup(`<b>${esc(e.title)}</b><br><span style="opacity:.75">${esc(e.org)}</span><br>${esc(e.start || '?')} bis ${esc(e.end || '?')}` +
          (e.reason ? `<br><span style="font-size:13px">${esc(cut(e.reason, 220))}</span>` : '') +
          (e.oepnv ? `<br><b>Bus und Bahn:</b> ${esc(cut(e.oepnv, 160))}` : '') +
          (e.detour ? `<br><b>Umleitung:</b> ${esc(cut(e.detour, 160))}` : '') +
          (e.link ? `<br><a href="${esc(e.link)}" target="_blank" rel="noopener">mehr dazu</a>` : ''), { maxWidth: 300 }).addTo(layer);
    }
    o.onCount && o.onCount(list.length, source);
  }
  function setOn(v) {
    on = v;
    if (v) { layer.addTo(map); load(); timer = timer || setInterval(load, 15 * 60e3) }
    else { map.removeLayer(layer); clearInterval(timer); timer = null; o.onCount && o.onCount(null) }
  }
  // Stil einmal anlegen: orangefarbenes Warndreieck
  if (!document.getElementById('rw-style')) {
    const st = document.createElement('style'); st.id = 'rw-style';
    st.textContent = `.rw span{display:block;width:18px;height:16px;background:#f39200;clip-path:polygon(50% 0,100% 100%,0 100%);position:relative;filter:drop-shadow(0 0 1.5px rgba(0,0,0,.9))}
.rw span::after{content:"!";position:absolute;left:0;right:0;top:3px;text-align:center;font:800 10px/1 Archivo,system-ui;color:#111}.rw span.hot{background:#e4002b}.rw span.hot::after{color:#fff}`;
    document.head.appendChild(st);
  }
  return { layer, load, setOn, fetchList };
};

// Verkehrsmeldungen der Polizei Hamburg (Sperrungen, Stau, Baustellen, Wartung) als Ebene auf der Live-Karte.
// Quelle: Freie und Hansestadt Hamburg, Polizei, Datenlizenz Deutschland Namensnennung 2.0.
//   HHPolizei(map, {count(n)}) -> {an(), aus(), liste}
(function () {
  'use strict';
  window.HHPolizei = function (map, o) {
    o = o || {};
    const URL = 'https://api.hamburg.de/datasets/v1/verkehrsinformation/collections/hauptmeldungen_aktuell/items?f=json&limit=1000';
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const ART = {
      STAU: { ic: '🚗', n: 'Stau', c: '#e4002b' },
      SPERRUNG: { ic: '⛔', n: 'Sperrung', c: '#e4002b' },
      UNFALL: { ic: '💥', n: 'Unfall', c: '#e4002b' },
      BAUSTELLE: { ic: '🚧', n: 'Baustelle', c: '#f39200' },
      WARTUNG: { ic: '🔧', n: 'Wartung', c: '#f39200' },
      HINWEIS_FUER_VERKEHRSTEILNEHMER: { ic: '⚠️', n: 'Hinweis', c: '#f39200' }
    };
    const st = document.createElement('style');
    st.textContent = `.pol-ic{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:13px;background:#fff;border:2px solid var(--c);box-shadow:0 1px 4px rgba(0,0,0,.35)}
.pol-ic.neu{box-shadow:0 0 0 3px color-mix(in srgb,var(--c) 45%,transparent),0 1px 4px rgba(0,0,0,.35)}
.pol{max-width:280px;font:13px/1.4 system-ui}.pol b{font-size:14px}.pol p{margin:4px 0;white-space:pre-line}.pol small{color:#7f8791}`;
    document.head.appendChild(st);
    // Zeiten der Schnittstelle sind UTC ohne Zeitzone
    const zeit = s => s ? new Date(s.replace(' ', 'T').replace(/\.\d+$/, '') + 'Z') : null;
    const fmt = d => d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const layer = L.layerGroup();
    let timer = null, liste = [];

    async function laden() {
      try {
        // fällt die Stadt aus, der Spiegel auf dem eigenen Server (server/hamburg.py)
        const hol = u => fetch(u).then(r => { if (!r.ok) throw new Error(r.status); return r.json() });
        const d = await hol(URL).catch(() => hol('https://motis.staucast.de/daten/hamburg/polizei.json')), now = Date.now();
        liste = (d.features || []).filter(f => {
          const p = f.properties || {}, e = zeit(p.end), s = zeit(p.start);
          if (e && e < now) return false;                       // abgelaufen
          if (s && s > now + 864e5) return false;               // erst später
          return !/Gefahr besteht nicht mehr|aufgehoben/i.test(p.description || '');
        });
        layer.clearLayers();
        for (const f of liste) {
          const p = f.properties, a = ART[p.status] || ART.HINWEIS_FUER_VERKEHRSTEILNEHMER, s = zeit(p.start), e = zeit(p.end);
          const neu = s && now - s < 6 * 3600e3;
          const [lon, lat] = f.geometry.coordinates;
          const txt = String(p.description || '').split('\n');
          L.marker([lat, lon], { icon: L.divIcon({ className: '', html: `<div class="pol-ic${neu ? ' neu' : ''}" style="--c:${a.c}">${a.ic}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }), zIndexOffset: a.c === '#e4002b' ? 500 : 0 })
            .bindPopup(`<div class="pol"><b>${a.ic} ${a.n}: ${esc(txt[0].replace(/^Hamburg,\s*/, ''))}</b><p>${esc(txt.slice(1).join('\n'))}</p>` +
              `<small>${s ? 'seit ' + fmt(s) : ''}${e ? (s ? ', ' : '') + 'bis ' + fmt(e) : ''} · Polizei Hamburg</small></div>`)
            .addTo(layer);
        }
        o.count && o.count(liste.length);
      } catch (e) { o.count && o.count(null) }
    }
    return {
      an() { layer.addTo(map); laden(); clearInterval(timer); timer = setInterval(laden, 5 * 60e3) },
      aus() { map.removeLayer(layer); clearInterval(timer); timer = null; o.count && o.count(undefined) },
      get liste() { return liste }
    };
  };
})();

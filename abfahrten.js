// Abfahrtstafel: ab Zoomstufe 15 erscheinen Haltestellen als kleine Punkte; Tippen zeigt die nächsten Abfahrten
// mit Verspätung, Gleis und Ausfällen (eigener MOTIS-Server, DELFI-Fahrplan und -Echtzeit).
//   HHAbfahrten(map, {TR, catOf(mode, line), badge(line, k, col), an()})
(function () {
  'use strict';
  window.HHAbfahrten = function (map, o) {
    const TR = o.TR, ZOOM = 15;
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const hm = d => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const st = document.createElement('style');
    st.textContent = `
.abf{min-width:250px;max-width:300px;font:13px system-ui}
.abf h3{margin:0 0 6px;font:800 15px Archivo,system-ui}
.abf table{width:100%;border-collapse:collapse}
.abf td{padding:3px 2px;vertical-align:middle;border-top:1px solid rgba(127,127,127,.18)}
.abf .z{white-space:nowrap;font-variant-numeric:tabular-nums}.abf .z s{opacity:.55;margin-right:3px}
.abf .sp{color:#e4002b;font-weight:700}.abf .pk{color:#2ea836;font-weight:700}
.abf .ri{overflow:hidden;text-overflow:ellipsis;max-width:120px;white-space:nowrap}
.abf .gl{color:#7f8791;font-size:11px;text-align:right;white-space:nowrap}
.abf .aus td{opacity:.6}.abf .aus .ri{text-decoration:line-through}
.abf .fuss{margin-top:6px;font-size:11px;color:#7f8791}
.abf button{border:1px solid rgba(127,127,127,.35);background:none;color:inherit;border-radius:6px;padding:3px 8px;font:600 12px system-ui;cursor:pointer;margin-top:6px}`;
    document.head.appendChild(st);

    // über der Fahrzeug-Leinwand, aber als SVG: nur die Punkte selbst fangen Klicks, alles andere geht durch
    if (!map.getPane('halte')) { map.createPane('halte').style.zIndex = 405; map.getPane('halte').style.pointerEvents = 'none' }
    const svg = L.svg({ pane: 'halte' });
    const layer = L.layerGroup().addTo(map);
    let req = 0, shown = new Map();

    async function laden() {
      const z = map.getZoom(), an = !o.an || o.an();
      if (z < ZOOM || !an) { layer.clearLayers(); shown.clear(); return }
      const b = map.getBounds().pad(.1), id = ++req;
      try {
        const r = await fetch(`${TR}/map/stops?min=${b.getSouth()},${b.getWest()}&max=${b.getNorth()},${b.getEast()}`);
        if (!r.ok || id !== req) return;
        const d = await r.json(), neu = new Map();
        // eine Haltestelle hat oft mehrere Steige mit gleichem Namen: nur einen Punkt je Name und Ort zeigen
        for (const s of d) {
          const k = s.name + '|' + s.lat.toFixed(3) + '|' + s.lon.toFixed(3);
          if (!neu.has(k)) neu.set(k, s);
        }
        for (const [k, m] of shown) if (!neu.has(k)) { layer.removeLayer(m); shown.delete(k) }
        for (const [k, s] of neu) {
          if (shown.has(k)) continue;
          const m = L.circleMarker([s.lat, s.lon], { pane: 'halte', renderer: svg, radius: 5, weight: 2, color: '#fff', fillColor: '#3b4452', fillOpacity: 1, opacity: .9 })
            .bindTooltip(s.name, { direction: 'top', offset: [0, -4] })
            .on('click', () => tafel(s, m));
          m.addTo(layer); shown.set(k, m);
        }
      } catch (e) { /* Punkte bleiben, wie sie sind */ }
    }

    async function tafel(s, m, mehr) {
      o.beimOeffnen && o.beimOeffnen();
      // Platz für die Kästen oben lassen, damit die Tafel nicht darunter verschwindet
      const mr = map.getContainer().getBoundingClientRect(), kaesten = [...document.querySelectorAll(o.verdeckt || '#jetzt')].map(e => e.getBoundingClientRect()).filter(r => r.height && r.left > mr.left + mr.width / 3);
      const oben = Math.min(mr.height * .45, Math.max(20, ...kaesten.map(r => r.bottom - mr.top + 10)));
      // linkes Menü: nur am breiten Bildschirm daneben bleiben
      const pl = document.querySelector(o.links || '#panel'), lr = pl && pl.getBoundingClientRect();
      const links = lr && lr.height > mr.height / 2 && lr.right - mr.left + 340 < mr.width ? lr.right - mr.left + 10 : 20;
      const p = L.popup({ maxWidth: 320, autoPanPaddingTopLeft: [links, oben], autoPanPaddingBottomRight: [60, 40] }).setLatLng([s.lat, s.lon]).setContent(`<div class="abf"><h3>${esc(s.name)}</h3>lädt …</div>`).openOn(map);
      try {
        const n = mehr ? 20 : 10;
        const d = await (await fetch(`${TR}/stoptimes?stopId=${encodeURIComponent(s.stopId)}&n=${n}&radius=100`)).json();
        const rows = (d.stopTimes || []).map(x => {
          const pl = x.place || {}, plan = new Date(pl.scheduledDeparture || pl.departure), ist = new Date(pl.departure || pl.scheduledDeparture);
          const dl = Math.round((ist - plan) / 6e4), aus = x.cancelled || x.tripCancelled || pl.cancelled;
          const line = String(x.routeShortName || x.displayName || '').replace(/\s*\(\d+\)$/, ''), k = o.catOf(x.mode, line);
          const col = /^[0-9a-f]{6}$/i.test(x.routeColor || '') && !['M', 'X', 'B', 'N', 'C', 'O'].includes(k) ? '#' + x.routeColor : null;
          const zeit = aus ? `<span class="sp">fällt aus</span>` : !x.realTime ? `${hm(plan)}` : dl >= 1 ? `<s>${hm(plan)}</s><span class="sp">${hm(ist)}</span>` : `<span class="pk">${hm(plan)}</span>`;
          const gleis = pl.track || pl.scheduledTrack;
          return `<tr class="${aus ? 'aus' : ''}"><td class="z">${zeit}</td><td>${o.badge(line, k, col)}</td><td class="ri" title="${esc(x.headsign)}">${esc(x.headsign)}</td><td class="gl">${gleis ? (/^[0-9]+[a-z]?$/i.test(gleis) && x.mode !== 'BUS' ? 'Gl. ' : 'Steig ') + esc(gleis) : ''}</td></tr>`;
        });
        p.setContent(`<div class="abf"><h3>${esc(s.name)}</h3>` +
          (rows.length ? `<table>${rows.join('')}</table>` : 'In der nächsten Zeit keine Abfahrten.') +
          `<div class="fuss">Grün: pünktlich laut Echtzeit · Rot: verspätet · ohne Farbe: nur Fahrplan</div>` +
          (!mehr && rows.length >= 10 ? `<button type="button" class="abf-mehr">Mehr Abfahrten</button>` : '') + `</div>`);
        const btn = p.getElement() && p.getElement().querySelector('.abf-mehr');
        if (btn) btn.onclick = () => tafel(s, m, true);
      } catch (e) {
        p.setContent(`<div class="abf"><h3>${esc(s.name)}</h3>Abfahrten gerade nicht abrufbar.</div>`);
      }
    }

    let t; map.on('moveend zoomend', () => { clearTimeout(t); t = setTimeout(laden, 300) });
    laden();
    return { laden };
  };
})();

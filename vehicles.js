// Live-Fahrzeuge (eigener MOTIS-Server) für eine Leaflet-Karte: Züge mit Wagen, Busse/Fähren als Linien-Schild.
// Benutzt von index.html (Live-Karte) und heatmap.html.
// const v = HHVehicles(map, {dark, filter:s=>bool, markLate:()=>bool, onCounts:(cnt,lateN)=>{}, onStatus:(text,err)=>{}});
window.HHVehicles = function (map, o = {}) {
  const TR = 'https://motis.staucast.de/api/v1';
  const CATS = [
    ['U', 'U-Bahn', '#0072bc', 'train', 3], ['S', 'S-Bahn', '#2ea836', 'train', 3], ['M', 'MetroBus', '#e2001a', 'bus'], ['X', 'XpressBus', '#00963f', 'bus'],
    ['B', 'Stadtbus', '#9c1c46', 'bus'], ['N', 'Nachtbus', '#4a4fb5', 'bus'], ['F', 'Fähre', '#009bb6', 'ship'], ['R', 'Regionalbahn', '#7f8791', 'train', 4],
    ['D', 'Fernverkehr', '#e6e6e6', 'train', 6], ['C', 'Fernbus', '#73d700', 'bus'], ['T', 'Tram', '#be1414', 'train', 2], ['O', 'Sonstige', '#a050c8', 'bus']];
  const CAT = Object.fromEntries(CATS.map(c => [c[0], { k: c[0], name: c[1], col: c[2], shape: c[3], wag: c[4] || 0 }]));
  const dark = !!o.dark, filter = o.filter || (() => true), markLate = o.markLate || (() => false);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function catOf(mode, line) {
    if (mode === 'SUBWAY') return 'U'; if (mode === 'METRO' || mode === 'SUBURBAN') return 'S'; if (mode === 'FERRY') return 'F';
    if (mode === 'REGIONAL_RAIL' || mode === 'REGIONAL_FAST_RAIL') return 'R'; if (mode === 'HIGHSPEED_RAIL' || mode === 'LONG_DISTANCE' || mode === 'NIGHT_RAIL') return 'D';
    if (mode === 'COACH') return 'C'; if (mode === 'TRAM') return 'T';
    if (mode === 'BUS') { const l = String(line).trim(); if (/^X\d/i.test(l)) return 'X'; const n = +l; if (/^\d+$/.test(l) && n >= 1 && n <= 27) return 'M'; if (n >= 600 && n <= 699) return 'N'; return 'B' }
    return 'O'
  }
  // Fernbusse heißen im Datenstrom "FlixBus 198" oder "Hanover to Tetovo": fürs Schild kürzen
  function short(k, line) {
    if (k !== 'C') return line;
    const m = /^flix\s*bus\s+(.+)$/i.exec(line); if (m) return 'Flix ' + m[1];
    return line.length <= 6 ? line : 'Fernbus';
  }
  function icon(c) {
    const f = c.col, st = dark ? '#0e1116' : '#fff';
    if (c.shape === 'train') { let r = ''; const n = Math.min(c.wag, 3);
      for (let i = 0; i < n; i++) { const x = 1 + i * 9.5, front = i === n - 1;
        r += `<path d="M${x} 4h${front ? 6 : 9}${front ? 'q3 0 3 4v3' : 'v7'}h-${front ? 9 : 9}z" fill="${f}" stroke="${st}" stroke-width=".8"/>`;
        for (let w = 0; w < (front ? 2 : 3); w++) r += `<rect x="${x + 1.2 + w * 2.6}" y="5.6" width="1.8" height="2.4" fill="#fff" opacity=".75"/>`;
        if (front) r += `<path d="M${x + 6.6} 5.4q1.6 .3 2 2.6h-2z" fill="#fff" opacity=".85"/>` }
      return `<svg viewBox="0 0 30 16" width="30" height="16" aria-hidden="true">${r}</svg>` }
    return `<svg viewBox="0 0 30 16" width="30" height="16" aria-hidden="true"><rect x="3" y="2" width="22" height="12" rx="6" fill="${f}" stroke="${st}"/><path d="M25 5l4 3-4 3z" fill="${f}"/></svg>`
  }
  function decode(s) { let i = 0, lat = 0, lng = 0; const out = []; while (i < s.length) { for (let w = 0; w < 2; w++) { let sh = 0, r = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5 } while (b >= 32); const v = (r & 1) ? ~(r >> 1) : (r >> 1); w ? lng += v : lat += v } out.push(L.latLng(lat / 1e5, lng / 1e5)) } return out }
  function px(s, z) { if (s.z !== z) { s.z = z; s.pp = s.ll.map(p => map.project(p, z)); s.cum = [0]; for (let i = 1; i < s.pp.length; i++)s.cum.push(s.cum[i - 1] + s.pp[i].distanceTo(s.pp[i - 1])); s.len = s.cum[s.cum.length - 1] } return s }
  function along(s, d) {
    const c = s.cum, p = s.pp; if (p.length < 2) return { x: p[0].x, y: p[0].y, a: 0 }; d = Math.max(0, Math.min(s.len, d)); let i = 1; while (i < c.length - 1 && c[i] < d) i++;
    const t = c[i] > c[i - 1] ? (d - c[i - 1]) / (c[i] - c[i - 1]) : 0, A = p[i - 1], B = p[i]; return { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, a: Math.atan2(B.y - A.y, B.x - A.x) }
  }
  // typische Zuglängen in Metern: U-Bahn Doppeleinheit, S-Bahn 1½ Einheiten, Regionalzug, ICE/IC
  const REAL = { U: 80, S: 130, R: 150, D: 200, T: 30 };
  const LATE = '#ffc400', DIM = .4;  // Verspätete gelb hervorheben, pünktliche blass
  const TILE = { U: 'U', S: 'S', R: 'R', D: 'IC', F: 'F', T: 'T' };
  const lum = h => { const n = parseInt(h.slice(1), 16); return ((n >> 16) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114) / 255 };

  if (!map.getPane('veh')) map.createPane('veh').style.zIndex = 450;
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d'); map.getPane('veh').appendChild(cv); cv.style.pointerEvents = 'none';
  const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r) };
  let segs = [], hits = [], boxes = [], on = true;

  async function load() {
    if (!on) return;
    // Linienfilter aktiv: ganz Hamburg laden (mit Bussen, daher Zoom 14), sonst nur den Ausschnitt
    const wide = o.wide && o.wide(), b = wide ? L.latLngBounds([53.39, 9.73], [53.74, 10.33]) : map.getBounds().pad(.1), now = Date.now();
    const q = new URLSearchParams({ zoom: wide ? 14 : Math.round(map.getZoom()), min: `${b.getSouth()},${b.getWest()}`, max: `${b.getNorth()},${b.getEast()}`, startTime: new Date(now - 30e3).toISOString(), endTime: new Date(now + 180e3).toISOString() });
    try {
      const r = await fetch(`${TR}/map/trips?${q}`); if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      // Zusatzfahrten ohne Linienangabe (der Server liefert dann routeShortName "?") weglassen
      const known = x => { const l = String(x.trips?.[0]?.routeShortName || '').trim(); return l && l !== '?' };
      // Geisterfahrten weglassen: Echtzeit, die eine Fahrt über 60 min später oder über 15 min früher zeigt, ist fast immer
      // eine falsche Zuordnung (der echte Bus fährt dann zusätzlich als eigene Fahrt)
      const sane = x => { if (!x.realTime) return true; const dl = (Date.parse(x.departure) - Date.parse(x.scheduledDeparture)) / 6e4; return dl <= 60 && dl >= -15 };
      segs = d.filter(x => x.polyline && known(x) && sane(x)).map(x => {
        const t = x.trips?.[0] || {}, line = t.routeShortName || '', k = catOf(x.mode, line), col = /^[0-9a-f]{6}$/i.test(x.routeColor || '') ? '#' + x.routeColor : null;
        return { trip: t.tripId, line, lab: short(k, line), cat: k, col: (CAT[k].shape === 'bus' ? null : col) || CAT[k].col, dep: Date.parse(x.departure), arr: Date.parse(x.arrival), delay: Math.round((Date.parse(x.departure) - Date.parse(x.scheduledDeparture)) / 6e4), rt: x.realTime, from: x.from?.name, to: x.to?.name, ll: decode(x.polyline) }
      });
      // je Abschnitt: wann fährt dieselbe Fahrt weiter (für das Stehen am Halt)
      { const by = {}; for (const s of segs) (by[s.trip] = by[s.trip] || []).push(s);
        for (const l of Object.values(by)) { l.sort((a, b) => a.dep - b.dep); l.forEach((s, i) => s.next = l[i + 1] ? l[i + 1].dep : null) } }
      o.onStatus && o.onStatus(`Stand ${new Date().toLocaleTimeString('de-DE')} · ${new Set(segs.map(s => s.trip)).size} Fahrten ${wide ? 'in ganz Hamburg' : 'im Ausschnitt'}`);
      draw();
    } catch (e) { o.onStatus && o.onStatus('Fahrzeugdaten nicht erreichbar (' + e.message + ')', true) }
  }

  // Anfahren und Bremsen statt gleichförmiger Fahrt: beschleunigen bis höchstens 20 s (höchstens ein Viertel der Zeit),
  // dann gleichmäßig, am Ende genauso abbremsen. Gleiche Ankunftszeit wie im Fahrplan.
  function fahrplan(now, s) {
    const T = Math.max(1, s.arr - s.dep), f = Math.min(1, Math.max(0, (now - s.dep) / T)), a = Math.min(.25, 20e3 / T), v = 1 / (1 - a);
    return f < a ? v * f * f / (2 * a) : f <= 1 - a ? v * (f - a / 2) : 1 - v * (1 - f) * (1 - f) / (2 * a);
  }
  function draw() {
    const size = map.getSize(), dpr = Math.min(2, devicePixelRatio || 1), z = map.getZoom(), og = map.getPixelOrigin(), tl = map.containerPointToLayerPoint([0, 0]);
    if (cv.width !== size.x * dpr || cv.height !== size.y * dpr) { cv.width = size.x * dpr; cv.height = size.y * dpr; cv.style.width = size.x + 'px'; cv.style.height = size.y + 'px' }
    L.DomUtil.setPosition(cv, tl); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size.x, size.y);
    const cnt = {}; for (const c of CATS) cnt[c[0]] = 0; hits = []; boxes = [];
    if (!on) { o.onCounts && o.onCounts(cnt, 0); return }
    const focus = !!(o.wide && o.wide()), far = z < 13 && !focus, mpp = 156543.03 * Math.cos(map.getCenter().lat * Math.PI / 180) / 2 ** z; /* Meter pro Pixel */ let lateN = 0; const badges = [], k = Math.max(.55, Math.min(1.7, .55 + (z - 11) * .25)), off = { x: og.x + tl.x, y: og.y + tl.y }, now = Date.now(), seen = new Set(), ml = markLate();
    const stroke = dark ? 'rgba(10,12,16,.9)' : 'rgba(255,255,255,.95)';
    // fahrende Abschnitte, dazu Fahrzeuge, die gerade an einem Halt stehen (Abschnitt eben zu Ende, Fahrt geht gleich weiter)
    const fahrt = segs.filter(s => now >= s.dep && now <= s.arr), dran = new Set(fahrt.map(s => s.trip));
    const halt = segs.filter(s => !dran.has(s.trip) && now > s.arr && now - s.arr < 90e3 && s.next != null && s.next > now && s.next - now < 120e3);
    const act = fahrt.concat(halt).sort((a, b) => (CAT[a.cat].shape === 'train') - (CAT[b.cat].shape === 'train'));
    for (const s of act) {
      if (seen.has(s.trip)) continue; seen.add(s.trip); cnt[s.cat]++;
      if (!filter(s)) continue;
      const late = s.rt && s.delay >= 3;  /* gelber Ring immer, Schild und Abblenden nur mit markLate */ if (late) lateN++;
      px(s, z); const head = s.len * fahrplan(now, s), c = CAT[s.cat];
      const h = along(s, head), hx = h.x - off.x, hy = h.y - off.y;
      if (hx < -60 || hy < -60 || hx > size.x + 60 || hy > size.y + 60) continue;
      ctx.lineWidth = late ? 2.4 : 1.2; ctx.strokeStyle = late ? LATE : stroke; ctx.fillStyle = s.col; ctx.globalAlpha = ml && !late ? DIM : 1;
      if (far && (c.shape === 'train' || c.k === 'F')) badges.push({ s, x: hx, y: hy, tile: TILE[c.k] || c.k, k: c.k, col: s.col, late, d: s.delay });  // weit raus: klares Symbol statt Wagen
      else if (c.shape === 'train') {
        // ab Zoom 16 maßstabsgetreu (typische Zuglänge, die echte steht nicht im Feed), darunter schematisch
        const gap = 1.4 * k, real = z >= 16 && REAL[c.k], ww = real ? 8 : 6.4 * k, wl = real ? Math.max(4, real / c.wag / mpp - gap) : (c.k === 'D' || c.k === 'R' ? 15 : 13) * k;
        for (let i = 0; i < c.wag; i++) {
          const p = along(s, head - i * (wl + gap) - wl / 2), first = i === 0, last = i === c.wag - 1;
          ctx.save(); ctx.translate(p.x - off.x, p.y - off.y); ctx.rotate(p.a);
          if (!last) { ctx.fillStyle = 'rgba(20,20,24,.85)'; ctx.fillRect(-wl / 2 - gap - .3, -ww * .28, gap + .6, ww * .56); ctx.fillStyle = s.col }  // Übergang zum nächsten Wagen
          const nose = ww * .42; rr(-wl / 2, -ww / 2, wl, ww, [last ? nose : 1.2 * k, first ? nose : 1.2 * k, first ? nose : 1.2 * k, last ? nose : 1.2 * k]); ctx.fill(); ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(-wl / 2 + 2 * k, -ww * .11, wl - 4 * k, ww * .22);  // Dachstreifen
          ctx.fillStyle = 'rgba(15,18,24,.85)';
          if (first) ctx.fillRect(wl / 2 - 2.6 * k, -ww / 2 + 1.1 * k, 1.1 * k, ww - 2.2 * k);  // Frontscheibe
          if (last && c.wag > 1) ctx.fillRect(-wl / 2 + 1.5 * k, -ww / 2 + 1.1 * k, 1.1 * k, ww - 2.2 * k);
          ctx.restore(); ctx.fillStyle = s.col
        }
        if (z >= 13 && s.line) badges.push({ s, x: hx, y: hy, a: h.a, t: s.line, col: s.col, late, d: s.delay, train: true, u: c.k === 'U' });
      } else badges.push({ s, x: hx, y: hy, a: h.a, t: s.lab, col: s.col, late, d: s.delay, dot: z < 14 && !focus, small: far });
      hits.push({ x: hx, y: hy, s });
    }
    const rank = g => g.tile ? 2 : g.train ? 1 : 0; badges.sort((p, q) => rank(p) - rank(q));  // Busse unten, Bahnen oben
    const fs = z >= 16 ? 12 : 11; ctx.font = `700 ${fs}px Archivo,system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const g of badges) {
      ctx.strokeStyle = g.late ? LATE : stroke; ctx.lineWidth = g.late ? 2.4 : 1.2; ctx.fillStyle = g.col; ctx.globalAlpha = ml && !g.late ? DIM : 1;
      if (g.tile) {  // U Quadrat, S Kreis, Fähre Raute, sonst abgerundetes Rechteck, jeweils mit Buchstabe
        const r = z <= 11 ? 6.5 : 7.5; g.rx = r; g.ty = g.y - r; ctx.beginPath();
        if (g.k === 'S') ctx.arc(g.x, g.y, r, 0, 7);
        else if (g.k === 'F') { const q = r * 1.25; ctx.moveTo(g.x, g.y - q); ctx.lineTo(g.x + q, g.y); ctx.lineTo(g.x, g.y + q); ctx.lineTo(g.x - q, g.y); ctx.closePath() }
        else { const w = g.tile.length > 1 ? r * 1.45 : r; ctx.roundRect(g.x - w, g.y - r, w * 2, r * 2, g.k === 'U' ? 1.5 : 3.5) }
        ctx.fill(); ctx.stroke(); ctx.fillStyle = lum(g.col) > .6 ? '#111' : '#fff';
        ctx.font = `800 ${Math.round(r * (g.tile.length > 1 ? 1.15 : 1.45))}px Archivo,system-ui`; ctx.fillText(g.tile, g.x, g.y + .7); ctx.font = `700 ${fs}px Archivo,system-ui`; continue
      }
      if (g.dot && g.small) { g.rx = 3; g.ty = g.y - 3; ctx.globalAlpha *= .85; ctx.beginPath(); ctx.arc(g.x, g.y, 2.8, 0, 7); ctx.fill(); ctx.lineWidth = .8; ctx.stroke(); ctx.globalAlpha = 1; continue }
      if (g.dot) {
        g.rx = 4; g.ty = g.y - 4; ctx.beginPath(); ctx.arc(g.x, g.y, 3.6, 0, 7); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(g.x + Math.cos(g.a) * 7, g.y + Math.sin(g.a) * 7); ctx.lineTo(g.x + Math.cos(g.a + 2.4) * 3.6, g.y + Math.sin(g.a + 2.4) * 3.6); ctx.lineTo(g.x + Math.cos(g.a - 2.4) * 3.6, g.y + Math.sin(g.a - 2.4) * 3.6); ctx.fill(); continue
      }
      const t = g.t || '?', w = Math.max(18, ctx.measureText(t).width + (g.u ? 12 : 10)), hh = fs + (g.u ? 6 : 5), bx = g.x, by = g.train ? g.y - hh - 2 : g.y;
      if (!g.train) { const r = Math.hypot(w / 2, hh / 2) + 3; ctx.beginPath(); ctx.moveTo(bx + Math.cos(g.a) * r, by + Math.sin(g.a) * r); ctx.lineTo(bx + Math.cos(g.a + .5) * (r - 6), by + Math.sin(g.a + .5) * (r - 6)); ctx.lineTo(bx + Math.cos(g.a - .5) * (r - 6), by + Math.sin(g.a - .5) * (r - 6)); ctx.closePath(); ctx.fill() }
      g.rx = w / 2; g.ty = by - hh / 2; g.x0 = bx; boxes.push({ x: g.x, y: g.y, s: g.s, x0: bx - w / 2 - 2, x1: bx + w / 2 + 2, y0: by - hh / 2 - 2, y1: by + hh / 2 + 2 });
      rr(bx - w / 2, by - hh / 2, w, hh, g.u ? 2 : hh / 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = lum(g.col) > .6 ? '#111' : '#fff'; ctx.fillText(t, bx, by + .5);
    }
    // Verspätung als kleines Schild "+7" oben rechts, unabhängig von der Linienfarbe gut sichtbar
    ctx.globalAlpha = 1;
    if (ml) { ctx.font = '800 10px Archivo,system-ui'; for (const g of badges) { if (!g.late || g.rx == null) continue;
      const t = '+' + g.d, tw = ctx.measureText(t).width + 7, x = (g.x0 ?? g.x) + g.rx - 3, y = g.ty - 4;
      rr(x, y - 6.5, tw, 13, 6.5); ctx.fillStyle = '#111'; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = LATE; ctx.stroke();
      ctx.fillStyle = LATE; ctx.fillText(t, x + tw / 2, y + .5) } }
    ctx.textAlign = 'start';
    o.onCounts && o.onCounts(cnt, lateN);
  }

  // aktuelle Positionen aller Fahrten, auf die pred passt (für "Linie suchen")
  function positions(pred) {
    const now = Date.now(), z = map.getZoom(), seen = new Set(), out = [];
    for (const s of segs) {
      if (now < s.dep || now > s.arr || seen.has(s.trip) || !pred(s)) continue; seen.add(s.trip);
      px(s, z); const h = along(s, s.len * (now - s.dep) / Math.max(1, s.arr - s.dep)); out.push({ s, ll: map.unproject([h.x, h.y], z) });
    }
    return out;
  }
  // Zuerst das Schild, das oben liegt und unter dem Finger ist (breite Schilder wie "Flix N380" ganz), sonst das nächste Fahrzeug
  function pick(cp) { for (let i = boxes.length - 1; i >= 0; i--) { const b = boxes[i]; if (cp.x >= b.x0 && cp.x <= b.x1 && cp.y >= b.y0 && cp.y <= b.y1) return b }
    let best = null, bd = 16 * 16; for (const h of hits) { const d = (h.x - cp.x) ** 2 + (h.y - cp.y) ** 2; if (d < bd) { bd = d; best = h } } return best }
  // Fernbus-Halte kommen englisch ("Hamburg central bus station"): auf Deutsch kürzen
  const de = n => String(n || '').replace(/central bus station|Central Bus Station \(ZOB\)/i, 'ZOB').replace(/central train station/i, 'Hbf').replace(/\s*\((metro|train) station\)/i, '').replace(/^Hanover\b/, 'Hannover').replace(/^ZOB Hamburg$/, 'Hamburg ZOB');
  map.on('click', e => {
    const h = pick(e.containerPoint); if (!h) return; const v = h.s, c = CAT[v.cat];
    L.DomEvent.stop(e.originalEvent);
    L.popup({ offset: [0, -6] }).setLatLng(map.containerPointToLatLng([h.x, h.y])).setContent(`${badge(v.cat === 'C' ? v.lab : v.line, v.cat, v.col)} <b>${esc(c.name)}</b><br>${esc(de(v.from))} → ${esc(de(v.to))}<br>` +
      (v.rt ? (v.delay > 0 ? `<span style="color:#e4002b;font-weight:600">+${v.delay} min verspätet</span>` : 'pünktlich') : 'nur Fahrplan, keine Echtzeit')).openOn(map)
  });
  map.on('mousemove', e => { map.getContainer().style.cursor = pick(e.containerPoint) ? 'pointer' : '' });
  // Beim Verschieben sofort mitzeichnen (sonst hinken die Fahrzeuge der Karte hinterher); die Uhr unten pausiert solange
  let moving = false;
  map.on('movestart', () => moving = true); map.on('moveend', () => moving = false);
  map.on('move zoomend resize', () => timed());
  map.on('zoomstart', () => cv.style.visibility = 'hidden'); map.on('zoomend', () => cv.style.visibility = '');
  let mt; map.on('moveend', () => { clearTimeout(mt); mt = setTimeout(load, 400) });
  setInterval(load, 45e3);
  // Fahrzeuge flüssig bewegen: nah dran oft neu zeichnen (sichtbare Bewegung), weit weg selten (dort bewegt sich kaum ein Pixel).
  // Im Hintergrund-Tab gar nicht. Bei "Bewegung reduzieren" nur alle 5 s.
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Passt sich dem Gerät an: dauert ein Bild lange, wird seltener gezeichnet (höchstens etwa 8 % der Rechenzeit).
  let lastDraw = 0, cost = 4;
  function timed() { const t0 = performance.now(); draw(); cost = cost * .8 + (performance.now() - t0) * .2 }
  (function tick(t) {
    const z = map.getZoom(), base = calm ? 5000 : z >= 14 ? 33 : z >= 13 ? 66 : z >= 12 ? 150 : 400, every = Math.max(base, cost * 12);
    if (!document.hidden && on && !moving && t - lastDraw >= every) { lastDraw = t; timed() }
    requestAnimationFrame(tick);
  })(0);
  load();
  // Linienschild als HTML (für Listen und Routen): U-Bahn eckig wie bei der Hochbahn, sonst abgerundet
  function badge(line, k, col) { col = col || CAT[k]?.col || '#888'; return `<span class="lb${k === 'U' ? ' u' : ''}" style="display:inline-block;min-width:28px;padding:${k === 'U' ? '2px 6px' : '1px 6px'};border-radius:${k === 'U' ? '2px' : '9px'};background:${col};color:${lum(col) > .6 ? '#111' : '#fff'};font:700 12px/1.4 Archivo,system-ui;text-align:center;vertical-align:middle">${esc(line)}</span>` }
  return { positions, badge, catOf, CATS, CAT, icon, draw, load, setOn(v) { on = v; if (v) load(); draw() } };
};

// Großveranstaltungen, die den Verkehr spürbar belasten: Heimspiele von HSV und FC St. Pauli.
// Quelle: OpenLigaDB (api.openligadb.de), 1. und 2. Bundesliga der laufenden Saison.
// Benutzt von index.html (Kartenebene) und route.html (Warnung auf der Route).
//   const ev = await HHEvents.list()          -> [{title, venue, ll, cap, area, transit, kickoff, from, to}]
//   HHEvents.layer(map, {onCount}).setOn(true)
window.HHEvents = (function () {
  const VENUES = {
    'Hamburger SV': { venue: 'Volksparkstadion', ll: [53.5872, 9.8986], cap: 57000, area: 'Stellingen, Bahrenfeld und die A7', transit: 'S-Bahn Stellingen und die Shuttlebusse' },
    'FC St. Pauli': { venue: 'Millerntor-Stadion', ll: [53.5546, 9.9678], cap: 29500, area: 'St. Pauli, Feldstraße und Reeperbahn', transit: 'U-Bahn Feldstraße und St. Pauli' },
  };
  const BEFORE = 2 * 3600e3, AFTER = 2.75 * 3600e3;  // Anreise ab 2 h vor Anpfiff; Spiel plus Abreise etwa 2¾ h
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let promise = null;

  async function list() {
    if (promise) return promise;
    promise = (async () => {
      const now = new Date(), season = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
      const key = 'stauwetter.events.' + now.toISOString().slice(0, 10);
      try { const c = JSON.parse(sessionStorage.getItem(key)); if (c) return c.map(e => ({ ...e, kickoff: new Date(e.kickoff), from: new Date(e.from), to: new Date(e.to) })) } catch (e) { }
      const res = await Promise.allSettled(['bl1', 'bl2'].map(l => fetch(`https://api.openligadb.de/getmatchdata/${l}/${season}`).then(r => r.ok ? r.json() : [])));
      const out = [];
      for (const r of res) if (r.status === 'fulfilled') for (const m of r.value) {
        const v = VENUES[m.team1?.teamName]; if (!v || !m.matchDateTimeUTC) continue;
        const k = new Date(m.matchDateTimeUTC); if (k.getTime() + AFTER < now.getTime()) continue;
        out.push({ title: `${m.team1.shortName || m.team1.teamName} – ${m.team2.shortName || m.team2.teamName}`, ...v, kickoff: k, from: new Date(k.getTime() - BEFORE), to: new Date(k.getTime() + AFTER) });
      }
      out.sort((a, b) => a.kickoff - b.kickoff);
      try { sessionStorage.setItem(key, JSON.stringify(out)) } catch (e) { }
      return out;
    })().catch(() => (promise = null, []));
    return promise;
  }
  const when = d => d.toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const hm = d => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  // Text für eine Warnung
  function text(e) {
    return `⚽ <b>${esc(e.title)}</b>, ${esc(when(e.kickoff))} Uhr im ${esc(e.venue)} (bis ${e.cap.toLocaleString('de-DE')} Zuschauer). ` +
      `Etwa ${hm(e.from)} bis ${hm(e.to)} Uhr ist rund um ${esc(e.area)} viel Verkehr, ${esc(e.transit)} sind sehr voll.`;
  }

  // Kartenebene: Stadion mit dem nächsten Heimspiel (innerhalb von 14 Tagen); heute rot hervorgehoben
  function layer(map, o = {}) {
    const lg = L.layerGroup();
    async function load() {
      const ev = await list(), now = new Date(), soon = ev.filter(e => e.kickoff - now < 14 * 864e5);
      lg.clearLayers(); const seen = new Set();
      for (const e of soon) {
        if (seen.has(e.venue)) continue; seen.add(e.venue);
        const today = sameDay(e.kickoff, now), live = now >= e.from && now <= e.to;
        L.marker(e.ll, { title: e.venue, icon: L.divIcon({ className: 'evm', html: `<span class="${live ? 'live' : today ? 'today' : ''}">⚽</span>${today ? `<b>${hm(e.kickoff)}</b>` : ''}`, iconSize: [26, 26], iconAnchor: [13, 13] }) })
          .bindPopup(`${text(e)}<br><span style="opacity:.7;font-size:12px">${live ? 'Gerade jetzt.' : today ? 'Heute.' : ''} Quelle: OpenLigaDB</span>`, { maxWidth: 300 }).addTo(lg);
      }
      o.onCount && o.onCount(soon.length);
    }
    return { layer: lg, load, setOn(v) { if (v) { lg.addTo(map); load() } else { map.removeLayer(lg); o.onCount && o.onCount(null) } } };
  }
  if (!document.getElementById('ev-style')) {
    const st = document.createElement('style'); st.id = 'ev-style';
    st.textContent = `.evm{position:relative}.evm span{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:#fff;font-size:15px;box-shadow:0 0 0 2px #111,0 2px 6px rgba(0,0,0,.5)}
.evm span.today{box-shadow:0 0 0 3px #f39200,0 2px 6px rgba(0,0,0,.5)}.evm span.live{box-shadow:0 0 0 3px #e4002b,0 0 0 7px rgba(228,0,43,.35)}
.evm b{position:absolute;left:30px;top:4px;white-space:nowrap;background:#111;color:#fff;font:700 12px/1.5 Archivo,system-ui;padding:0 5px;border-radius:4px}`;
    document.head.appendChild(st);
  }
  return { list, text, layer, VENUES };
})();

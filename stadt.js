// Stadtseiten: Wetter, amtliche Warnungen und Abfahrten am Hauptbahnhof, live geladen.
// Ort und Halt stehen in window.STADT (von stadt.py in die Seite geschrieben).
(() => {
  const C = window.STADT; if (!C) return;
  const TR = 'https://motis.staucast.de/api/v1', BS = 'https://api.brightsky.dev';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hm = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const day = t => t.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const set = (id, h) => { const el = $(id); el.innerHTML = el.querySelector('h2').outerHTML + h };

  // ---- Wetter und Warnungen (DWD über Bright Sky)
  const ICON = { 'clear-day': ['☀️', 'klar'], 'clear-night': ['🌙', 'klar'], 'partly-cloudy-day': ['⛅', 'wolkig'], 'partly-cloudy-night': ['☁️', 'wolkig'],
    cloudy: ['☁️', 'bedeckt'], fog: ['🌫️', 'Nebel'], wind: ['💨', 'windig'], rain: ['🌧️', 'Regen'], sleet: ['🌨️', 'Schneeregen'], snow: ['❄️', 'Schnee'],
    hail: ['🌨️', 'Hagel'], thunderstorm: ['⛈️', 'Gewitter'] };
  const SEV = ['minor', 'moderate', 'severe', 'extreme'], SEVC = { minor: '#f2c400', moderate: '#f39200', severe: '#e4002b', extreme: '#a0006e' };
  const pct1 = p => p.toFixed(1).replace('.', ',');
  const nass = x => (x.precipitation || 0) >= .1 || /rain|sleet|snow|hail|thunder/.test(x.condition || '');
  async function wetter() {
    const lat = C.lat.toFixed(2), lon = C.lon.toFixed(2), now = new Date(), morgen = new Date(now.getTime() + 864e5);
    try {
      const [cur, fc, al] = await Promise.all([
        fetch(`${BS}/current_weather?lat=${lat}&lon=${lon}`).then(r => r.json()),
        fetch(`${BS}/weather?lat=${lat}&lon=${lon}&date=${day(now)}&last_date=${day(morgen)}&tz=Europe/Berlin`).then(r => r.json()),
        fetch(`${BS}/alerts?lat=${lat}&lon=${lon}`).then(r => r.ok ? r.json() : { alerts: [] }).catch(() => ({ alerts: [] }))]);
      const w = cur.weather || {}, ic = ICON[w.icon] || ['🌡️', ''];
      jetztKachel(w);
      const next = (fc.weather || []).filter(x => { const t = Date.parse(x.timestamp); return t > now.getTime() && t <= now.getTime() + 8 * 3600e3 });
      const jetztNass = (w.precipitation_60 || 0) >= .1 || /rain|sleet|snow|hail|thunder/.test(w.condition || '');
      const wechsel = next.find(x => nass(x) !== jetztNass);
      const aus = jetztNass ? (wechsel ? `Nass bis etwa ${hm(wechsel.timestamp)} Uhr.` : 'Bleibt nass.') : (wechsel ? `Regen ab etwa ${hm(wechsel.timestamp)} Uhr.` : 'Bleibt trocken.');
      const temps = next.map(x => x.temperature).filter(x => x != null), tmin = temps.length ? Math.min(w.temperature, ...temps) : w.temperature;
      const wind = w.wind_gust_speed_10 ?? w.wind_speed_10;
      const warn = (al.alerts || []).filter(a => !a.expires || Date.parse(a.expires) > now.getTime()).sort((a, b) => SEV.indexOf(b.severity) - SEV.indexOf(a.severity));
      set('wetter', `<div class="wx"><span class="ic" aria-hidden="true">${ic[0]}</span><span class="gross">${w.temperature != null ? Math.round(w.temperature) + ' °C' : '–'}</span>` +
        `<span>${esc(ic[1])}${wind != null ? ` · Wind bis ${Math.round(wind)} km/h` : ''}<br>${aus}${tmin != null && tmin <= 1 ? ` Tiefstwert ${Math.round(tmin)} °C, Glätte möglich.` : ''}</span></div>` +
        (warn.length ? warn.slice(0, 3).map(a => `<p class="warn" style="--c:${SEVC[a.severity] || '#f2c400'}"><b>${esc(a.headline_de || a.event_de)}</b>${a.expires ? ` bis ${hm(a.expires)} Uhr` : ''}</p>`).join('')
          : '<p class="mute">Keine amtlichen Wetterwarnungen.</p>') +
        `<div class="std" aria-label="Die nächsten Stunden">${next.map(x => { const i = ICON[x.icon] || ['', '']; const p = x.precipitation || 0;
          return `<div${p >= .1 ? ' class="nass"' : ''}><span>${new Date(x.timestamp).getHours()}</span><span aria-hidden="true">${i[0]}</span><b>${x.temperature != null ? Math.round(x.temperature) + '°' : '–'}</b><small>${p >= .1 ? pct1(p) : ''}</small></div>` }).join('')}</div>`);
    } catch (e) { set('wetter', '<p class="mute">Wetter gerade nicht erreichbar.</p>') }
  }

  // ---- Abfahrten am Hauptbahnhof (eigener Routing-Server, Echtzeit aus DELFI): Züge oder Bus, Tram und U-Bahn
  const ART = { HIGHSPEED_RAIL: ['Fern', '#e4002b'], LONG_DISTANCE: ['Fern', '#e4002b'], NIGHT_RAIL: ['Fern', '#e4002b'], REGIONAL_FAST_RAIL: ['Regio', '#8a1538'], REGIONAL_RAIL: ['Regio', '#8a1538'],
    SUBURBAN: ['S', '#2ea836'], METRO: ['S', '#2ea836'], SUBWAY: ['U', '#0a5ca8'], TRAM: ['Tram', '#c8102e'], BUS: ['Bus', '#5b6470'], COACH: ['Fernbus', '#6aa84f'], FERRY: ['Fähre', '#0096c7'] };
  const ZUG = new Set(['HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_FAST_RAIL', 'REGIONAL_RAIL', 'SUBURBAN', 'METRO']);
  const dl = s => s.realTime ? Math.round((Date.parse(s.place.departure) - Date.parse(s.place.scheduledDeparture)) / 6e4) : null;
  const aus = s => s.cancelled || s.tripCancelled;
  const label = (s, a) => /^\d+$/.test(s.routeShortName || '') && (a[0] === 'Fern' || a[0] === 'Regio') ? a[0] + ' ' + s.routeShortName : s.routeShortName || a[0];
  let ansicht = 'zug', letzte = null;
  async function abfahrten() {
    try {
      const r = await fetch(`${TR}/stoptimes?stopId=${encodeURIComponent(C.stop)}&n=200&radius=300`); if (!r.ok) throw new Error(r.status);
      letzte = { d: await r.json(), t: Date.now() }; zeigeAbfahrten();
    } catch (e) { set('abfahrten', '<p class="mute">Abfahrten gerade nicht erreichbar.</p>') }
  }
  function zeigeAbfahrten() {
    if (!letzte) return; const now = letzte.t;
    const alle = (letzte.d.stopTimes || []).filter(s => s.place?.departure && Date.parse(s.place.departure) >= now - 60e3);
    const zug = alle.filter(s => ZUG.has(s.mode)), oepnv = alle.filter(s => !ZUG.has(s.mode) && s.mode !== 'COACH');
    if (ansicht === 'zug' && !zug.length && oepnv.length) ansicht = 'oepnv';
    let st = ansicht === 'zug' ? zug : oepnv;
    const seen = new Set(); st = st.filter(s => { const k = (s.routeShortName || '') + s.headsign + s.place.scheduledDeparture; if (seen.has(k)) return false; seen.add(k); return true });
    const wer = ansicht === 'zug' ? 'Züge' : 'Busse und Bahnen';
    const rt = st.filter(s => s.realTime && !aus(s)), spaet = rt.filter(s => dl(s) >= 3), ausN = st.filter(aus).length;
    const kz = rt.length >= 5 ? `<p class="kennz"><b>${Math.round(spaet.length / rt.length * 100)} %</b> der nächsten ${rt.length} ${wer} mit Echtzeit sind mindestens 3 Minuten zu spät` +
      (spaet.length ? `, im Schnitt ${Math.round(spaet.reduce((a, s) => a + dl(s), 0) / spaet.length)} min` : '') + `.${ausN ? ` ${ausN} ${ausN === 1 ? 'Fahrt fällt' : 'Fahrten fallen'} aus.` : ''}</p>` : '';
    const li = st.slice(0, 15).map(s => {
      const a = ART[s.mode] || ['', '#5b6470'], d0 = dl(s), x = aus(s);
      const zeit = d0 > 0 ? `${hm(s.place.departure)}<s>${hm(s.place.scheduledDeparture)}</s>` : hm(s.place.scheduledDeparture);
      const stt = x ? '<span class="spaet">fällt aus</span>' : d0 == null ? '<span class="mute">Plan</span>' : d0 >= 3 ? `<span class="spaet">+${d0} min</span>` : '<span class="ok">pünktlich</span>';
      const ort = s.place.track ? `${ZUG.has(s.mode) ? 'Gleis' : 'Steig'} ${s.place.track}` : (!ZUG.has(s.mode) && s.place.name && s.place.name !== C.halt ? s.place.name : '');
      return `<li><span class="z">${zeit}</span><span><span class="l" style="--b:${a[1]}">${esc(label(s, a))}</span></span>` +
        `<span>${esc(s.headsign || '')}${ort ? `<span class="gl">${esc(ort)}</span>` : ''}</span><span class="st">${stt}</span></li>`;
    }).join('');
    const tab = (k, n, c) => `<button type="button" role="tab" aria-selected="${ansicht === k}" data-a="${k}"${c ? '' : ' disabled'}>${n}</button>`;
    set('abfahrten', `<div class="tabs" role="tablist">${tab('zug', 'Züge', zug.length)}${tab('oepnv', 'Bus, Tram, U-Bahn', oepnv.length)}</div>` + kz +
      (li ? `<ul class="dep">${li}</ul>` : '<p class="mute">Gerade keine Abfahrten.</p>') + `<p class="mute">Stand ${hm(now)} Uhr, wird jede Minute aktualisiert.</p>`);
    for (const b of $('abfahrten').querySelectorAll('.tabs button')) b.onclick = () => { ansicht = b.dataset.a; zeigeAbfahrten() };
  }

  // ---- Bus und Bahn in der ganzen Stadt: alle Fahrten, die gerade unterwegs sind (rund 8 km um die Mitte)
  const GRUPPE = { SUBWAY: 'U-Bahn', TRAM: 'Straßenbahn', BUS: 'Bus', SUBURBAN: 'S-Bahn', METRO: 'S-Bahn', REGIONAL_RAIL: 'Regionalzug', REGIONAL_FAST_RAIL: 'Regionalzug', FERRY: 'Fähre' };
  async function stadtweit() {
    try {
      const now = Date.now(), q = new URLSearchParams({ zoom: 14, min: `${C.lat - .07},${C.lon - .11}`, max: `${C.lat + .07},${C.lon + .11}`,
        startTime: new Date(now - 120e3).toISOString(), endTime: new Date(now + 180e3).toISOString() });
      const r = await fetch(`${TR}/map/trips?${q}`); if (!r.ok) throw new Error(r.status);
      const segs = await r.json(), fahrt = new Map();
      // je Fahrt der Abschnitt, der gerade gefahren wird (oder der nächste), mit seiner Echtzeit-Verspätung
      for (const x of segs) {
        const id = x.trips?.[0]?.tripId, g = GRUPPE[x.mode]; if (!id || !g || !x.realTime) continue;
        const dep = Date.parse(x.departure), d = Math.round((dep - Date.parse(x.scheduledDeparture)) / 6e4), line = x.trips[0].routeShortName || '';
        if (d > 60 || d < -15 || !line || line === '?') continue;  // Fehlzuordnungen weglassen, wie auf der Live-Karte
        const alt = fahrt.get(id); if (!alt || Math.abs(dep - now) < Math.abs(alt.dep - now)) fahrt.set(id, { g, d, line, mode: x.mode, dep });
      }
      const f = [...fahrt.values()];
      if (f.length < 12) {  // gerade wenig unterwegs: Stand von heute aus der eigenen Messung zeigen
        try {
          const rl = await (await fetch('https://motis.staucast.de/daten/rangliste.json')).json();
          const s = (rl.heute?.staedte || []).find(x => x.stadt === C.name);
          if (s && s.n >= 50) { set('oepnv', `<p><b>${Math.round(s.spaet * 100)} %</b> von ${s.n.toLocaleString('de-DE')} heute gemessenen Fahrten waren mindestens 3 Minuten zu spät, im Schnitt ${s.schnitt.toLocaleString('de-DE')} Minuten.</p><p class="mute">Gerade sind nur wenige Fahrten mit Echtzeit unterwegs; die Zahl oben ist der Stand von heute. <a href="/rangliste.html">Unpünktlichste Linien</a></p>`); return }
        } catch (e) {}
        set('oepnv', '<p class="mute">Gerade sind nur wenige Fahrten mit Echtzeit unterwegs. <a href="/rangliste.html">Zur Rangliste</a></p>'); return
      }
      const sp = f.filter(x => x.d >= 3), pc = n => Math.round(n * 100);
      const gruppen = [...new Set(f.map(x => x.g))].map(g => { const a = f.filter(x => x.g === g), s = a.filter(x => x.d >= 3); return { g, n: a.length, s: s.length } })
        .filter(x => x.n >= 5).sort((a, b) => b.n - a.n);
      const lin = {}; for (const x of f) { const k = x.mode + '|' + x.line; (lin[k] = lin[k] || { line: x.line, mode: x.mode, d: [] }).d.push(x.d) }
      const schlimm = Object.values(lin).filter(l => l.d.length >= 2).map(l => ({ ...l, m: l.d.reduce((a, b) => a + b, 0) / l.d.length })).filter(l => l.m >= 3).sort((a, b) => b.m - a.m).slice(0, 5);
      const ton = p => p >= .3 ? 'var(--red)' : p >= .15 ? 'var(--mid)' : 'var(--ok)';
      set('oepnv', `<p class="kennz"><b style="color:${ton(sp.length / f.length)}">${pc(sp.length / f.length)} %</b> von ${f.length} Fahrten mit Echtzeit sind gerade mindestens 3 Minuten zu spät` +
        (sp.length ? `, im Schnitt ${Math.round(sp.reduce((a, x) => a + x.d, 0) / sp.length)} min` : '') + '.</p>' +
        `<table><thead><tr><th></th><th class="n">unterwegs</th><th class="n">zu spät</th></tr></thead><tbody>${gruppen.map(x => `<tr><th scope=row>${x.g}</th><td class="n">${x.n}</td><td class="n">${pc(x.s / x.n)} %</td></tr>`).join('')}</tbody></table>` +
        (schlimm.length ? `<p>Am spätesten: ${schlimm.map(l => { const a = ART[l.mode] || ['', '#5b6470']; return `<span class="l" style="--b:${a[1]}">${esc(l.line)}</span> +${Math.round(l.m)}` }).join(' &nbsp; ')}</p>` : '') +
        `<p class="mute">Alle Busse und Bahnen im Umkreis von etwa 8 km um die Mitte, die gerade fahren. Stand ${hm(now)} Uhr.</p>`);
    } catch (e) { set('oepnv', '<p class="mute">Bus und Bahn gerade nicht erreichbar.</p>') }
  }
  // ---- Wetter-Kacheln oben: antippen hebt die Spalte in den Tabellen hervor und springt dorthin
  const kacheln = [...document.querySelectorAll('.wk[data-w]')];
  for (const b of kacheln) b.onclick = () => {
    const an = b.getAttribute('aria-pressed') !== 'true';
    for (const k of kacheln) k.setAttribute('aria-pressed', String(an && k === b));
    if (an) { document.body.dataset.wx = b.dataset.w; $('puenktlich')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) } else delete document.body.dataset.wx;
  };
  function jetztKachel(w) {
    // Klasse wie in der Auswertung: Schnee vor Regen, Sturm ab 62 km/h Böen
    const nassJ = (w.precipitation_60 || 0) >= .1 || /rain|sleet|snow|hail|thunder/.test(w.condition || '');
    const k = /snow|sleet/.test(w.condition || '') || (nassJ && w.temperature != null && w.temperature <= 1) ? 's' : (w.wind_gust_speed_10 || 0) >= 62 ? 'w' : nassJ ? 'n' : 't';
    for (const b of kacheln) { b.querySelector('.jetzt')?.remove(); if (b.dataset.w === k) b.insertAdjacentHTML('beforeend', '<span class="jetzt">jetzt</span>') }
  }
  wetter(); abfahrten(); stadtweit();
  setInterval(() => { if (!document.hidden) abfahrten() }, 60e3);
  setInterval(() => { if (!document.hidden) stadtweit() }, 120e3);
  setInterval(() => { if (!document.hidden) wetter() }, 600e3);
})();

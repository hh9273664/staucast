// "Hamburg jetzt": schwebender Kasten auf der Live-Karte. Wie läuft es gerade in Hamburg, um mich, um einen Ort oder in Deutschland?
// Bus und Bahn (eigener MOTIS-Server), Straße (Verkehrslage der Stadt), Wetter (DWD über Bright Sky),
// Fußball heute (OpenLigaDB). Vergleich mit "üblich" aus der eigenen Auswertung (data/heatmap.json).
//   HHJetzt(el, {catOf, badge, onLate(), onLine(line), onTraffic(), onPlace(ll)})
window.HHJetzt = function (el, o) {
  const TR = 'https://motis.staucast.de/api/v1';
  const VL = 'https://api.hamburg.de/datasets/v1/verkehrslage/collections/verkehrslage/items';
  const BS = 'https://api.brightsky.dev';
  // Deutschland: Messung des eigenen Servers in 40 Städten (alle 5 Minuten, alle Verkehrsmittel, mit Wetter je Stadt)
  const RL = location.hostname === 'localhost' ? 'data/hm-test/rangliste.json' : 'https://motis.staucast.de/daten/rangliste.json';
  let rlP = null, rlT = 0;
  const rangliste = () => { if (!rlP || Date.now() - rlT > 120e3) { rlT = Date.now(); rlP = fetch(RL, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json() }).catch(e => { rlP = null; throw e }) } return rlP };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hm = d => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const num = n => Number(n).toLocaleString('de-DE');
  const pc = x => Math.round(x * 100) + ' %';
  const pc1 = x => (x * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %';
  const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // ---- Einordnung wie in aggregate.py (Wetterklasse, Tageszeit, Tagesart)
  const WET = new Set(['rain', 'sleet', 'snow', 'hail', 'thunderstorm']), SNOW = new Set(['snow', 'sleet']);
  function wxKind(p, cond, temp) {
    const wet = (p || 0) >= .1 || WET.has(cond);
    if (SNOW.has(cond) || (wet && temp != null && temp <= 1)) return 'schnee';
    if (wet) return 'nass';
    return temp != null && temp >= 28 ? 'hitze' : 'trocken';
  }
  // Tageszeit und Tag immer nach deutscher Zeit, auch wenn der Browser in einer anderen Zeitzone läuft
  const BZ = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const berlin = t => { const p = {}; for (const x of BZ.formatToParts(t)) p[x.type] = x.value; return { h: +p.hour, ymd: `${p.year}-${p.month}-${p.day}`, we: p.weekday === 'Sat' || p.weekday === 'Sun' } };
  const tband = t => { const h = berlin(t).h; return h >= 6 && h < 9 ? 'frueh' : h >= 9 && h < 15 ? 'tag' : h >= 15 && h < 19 ? 'abend' : 'nacht' };
  const dtype = t => { const b = berlin(t), s = b.ymd; if (b.we || H?.holidays?.includes(s)) return 'wochenende'; return H?.school?.includes(s) ? 'ferien' : 'werktag' };
  let H = null;
  // kleiner Auszug (jetzt.json); falls es den noch nicht gibt, die ganze Auswertung
  const hP = fetch('data/jetzt.json').then(r => r.ok ? r.json() : fetch('data/heatmap.json').then(r => r.ok ? r.json() : null)).then(d => H = d).catch(() => null);
  const cellOf = (wx, t) => H ? H.cells.findIndex(c => c[0] === wx && c[1] === tband(t) && c[2] === dtype(t)) : -1;
  // übliche Verspätungsquote aus der Auswertung (alle Linien) für eine Zelle; null bei zu wenig Messungen
  function usualLate(c) {
    if (!H || c < 0) return null; let n = 0, x = 0;
    if (H.late_n) { n = H.late_n[c] || 0; x = H.late_x[c] || 0 }
    else for (const l of H.lines) { n += l.n[c] || 0; x += l.x[c] || 0 }
    return n >= 800 ? x / n : null;
  }
  // üblicher Anteil des Straßennetzes mit dichtem Verkehr oder Stau (erst ab 6 Abfragen in dieser Zelle)
  function usualShare(c) { return H?.jamshare && c >= 0 && H.jamshare_n[c] >= 6 ? H.jamshare[c] : null }

  const S = { tr: null, rd: null, wx: null, ev: null };

  // ---- Gebiet: Hamburg, Umkreis um mich, Umkreis um einen Ort, ganz Deutschland (wird im Browser gemerkt)
  const HH = [53.5511, 9.9937];
  const inHH = c => c && c[0] > 53.39 && c[0] < 53.74 && c[1] > 9.73 && c[1] < 10.33;
  const RADIEN = [1, 3, 5, 10, 25];
  let A = (() => { try { const a = JSON.parse(localStorage.getItem('staucast.gebiet')); if (a && ['hh', 'ich', 'ort', 'de'].includes(a.m) && (a.m !== 'ort' || a.c)) return a } catch (e) {} return { m: 'hh', r: 5 } })();
  if (!RADIEN.includes(A.r)) A.r = 5;
  function merken() {
    // beim eigenen Standort nur die Wahl merken, nie die Koordinaten
    const a = { m: A.m, r: A.r }; if (A.m === 'ort') { a.c = A.c; a.name = A.name }
    try { localStorage.setItem('staucast.gebiet', JSON.stringify(a)) } catch (e) {}
    window.dispatchEvent(new CustomEvent('staucast:gebiet-intern', { detail: a }));
  }
  const hhArt = () => A.m === 'hh' || (A.m !== 'de' && inHH(A.c));
  const gebietName = () => A.m === 'hh' ? 'Hamburg' : A.m === 'de' ? 'Deutschland' : A.m === 'ich' ? `Um dich, ${A.r} km` : `${A.name}, ${A.r} km`;
  const gebietIn = () => A.m === 'hh' ? 'in Hamburg' : A.m === 'de' ? 'in 40 deutschen Städten' : `im Umkreis von ${A.r} km${A.m === 'ich' ? ' um dich' : ' um ' + esc(A.name)}`;
  const mitte = () => A.m === 'hh' ? HH : A.m === 'de' ? (o.center ? o.center() : HH) : (A.c || HH);
  function abstand(a, b) { const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r; return Math.sqrt(x * x + y * y) * 6371 }

  // ---- Bus und Bahn in ganz Hamburg (gleiche Regeln wie die Karte: keine Fahrten ohne Linie, keine Geisterfahrten)
  async function transit() {
    const now = Date.now();
    if (A.m === 'ich' && !A.c) throw new Error('kein Standort');
    if (A.m === 'de') {
      const d = await rangliste(), st = d.jetzt?.staedte || [];
      let n = 0, late = 0, sum = 0;
      for (const s of st) { n += s.n; late += Math.round(s.n * s.spaet); sum += s.n * s.schnitt }
      if (!n) throw new Error('leer');
      const worst = (d.jetzt?.linien || []).slice(0, 4).map(x => ({ line: x.linie, k: { Bus: 'B', 'Straßenbahn': 'T', 'U-Bahn': 'U', 'S-Bahn': 'S', 'Fähre': 'F' }[x.art] || 'R', col: null, n: 1, d: x.schnitt, stadt: x.stadt }));
      return { n, late, avg: sum / n, worst, de: st.length, t: new Date(d.stand) };
    }
    let zoom = 10, min = '53.39,9.73', max = '53.74,10.33', rad = null;
    if (A.m === 'de') { zoom = 8; min = '47.2,5.8'; max = '55.1,15.1' }
    else if (A.m !== 'hh') {
      const c = A.c, dy = A.r / 111, dx = A.r / (111 * Math.cos(c[0] * Math.PI / 180));
      min = `${c[0] - dy},${c[1] - dx}`; max = `${c[0] + dy},${c[1] + dx}`; rad = A.r;
    }
    let d;
    // bei sehr vielen Fahrten verlangt der Server eine kleinere Zoomstufe (dann fehlen nur die Busse)
    for (; zoom >= 6; zoom--) {
      const q = new URLSearchParams({ zoom, min, max, startTime: new Date(now - 120e3).toISOString(), endTime: new Date(now + 30e3).toISOString() });
      const r = await fetch(`${TR}/map/trips?${q}`); if (!r.ok) throw new Error(r.status);
      d = await r.json(); if (Array.isArray(d)) break;
    }
    if (!Array.isArray(d)) throw new Error('zu viele Fahrten');
    const seen = new Set(), per = {}; let n = 0, late = 0, sum = 0;
    for (const x of d) {
      if (rad && x.from && x.to && abstand(A.c, [(x.from.lat + x.to.lat) / 2, (x.from.lon + x.to.lon) / 2]) > rad) continue;
      const t = x.trips?.[0] || {}, raw = String(t.routeShortName || '').trim();
      if (!raw || raw === '?' || !x.realTime || seen.has(t.tripId)) continue;
      // die Schnittstelle liefert auch gerade beendete Abschnitte: alle Fahrten der letzten 2 Minuten zählen
      const dep = Date.parse(x.departure), arr = Date.parse(x.arrival); if (arr < now - 120e3 || dep > now + 30e3) continue;
      const dl = (dep - Date.parse(x.scheduledDeparture)) / 6e4; if (dl > 60 || dl < -15) continue;
      seen.add(t.tripId);
      const line = raw.replace(/\s*\(\d+\)$/, ''), k = o.catOf(x.mode, line), lt = dl >= 3;
      n++; late += lt; if (lt) sum += dl;
      const p = per[line] || (per[line] = { line, k, col: /^[0-9a-f]{6}$/i.test(x.routeColor || '') && !['M', 'X', 'B', 'N', 'C', 'O'].includes(k) ? '#' + x.routeColor : null, n: 0, d: 0 });
      p.n++; p.d += Math.max(0, dl);
    }
    const worst = Object.values(per).filter(p => p.n >= 2 && p.d / p.n >= 3).sort((a, b) => b.d / b.n - a.d / a.n).slice(0, 4);
    return { n, late, avg: late ? sum / late : 0, worst, t: new Date() };
  }

  // ---- Straße: Zahl der Abschnitte je Zustand (die Stadt-API zählt mit, daher nur je 1 Datensatz holen)
  async function road() {
    if (!hhArt()) {
      // andere Städte: offene Verkehrsdaten der Stadt über den eigenen Server, Abschnitte im Umkreis
      if (A.m === 'de' || !window.staucastStadtverkehr) return { skip: true };
      const sv = await window.staucastStadtverkehr(), um = mitte(), weit = Math.max(8, A.r);
      for (const s of Object.values(sv?.staedte || {})) {
        const ab = s.abschnitte.filter(a => a.g.some(p => abstand(um, p) < weit));
        if (ab.length < 5) continue;
        const z = k => ab.filter(a => a.k === k).length;
        return { share: (z('dicht') + z('zäh') + z('gestaut')) / ab.length, heavy: (z('zäh') + z('gestaut')) / ab.length, n: ab.length, stadt: s.name, quelle: s.quelle, t: new Date(s.stand) };
      }
      return { skip: true };
    }
    const get = async k => { const r = await fetch(`${VL}?f=json&limit=1&skipGeometry=true${k ? '&zustandsklasse=' + encodeURIComponent(k) : ''}`); if (!r.ok) throw new Error(r.status); return r.json() };
    // Gesamtzahl mitzählen: die Stadt liefert Abschnitte teils doppelt, daher Anteile statt Stückzahlen
    let all, di, za, ge;
    try { [all, di, za, ge] = await Promise.all(['', 'dicht', 'zäh', 'gestaut'].map(get)) }
    catch (e) {
      // Stadt antwortet nicht: Zählung vom Spiegel auf dem eigenen Server (server/hamburg.py), höchstens 15 min alt
      const r = await fetch('https://motis.staucast.de/daten/hamburg/verkehrslage-zahlen.json', { cache: 'no-store' }); if (!r.ok) throw e;
      const z = await r.json(); if (!z.n || Date.now() - Date.parse(z.stand) > 15 * 60e3) throw e;
      const c = z.c || {}, h = (c['zäh'] || 0) + (c.gestaut || 0);
      return { share: ((c.dicht || 0) + h) / z.n, heavy: h / z.n, t: new Date(z.zeit || z.stand) };
    }
    const ts = di.features?.[0]?.properties?.zeitstempel, n = all.numberMatched || 0;
    if (!n) throw new Error('leer');
    return { share: ((di.numberMatched || 0) + (za.numberMatched || 0) + (ge.numberMatched || 0)) / n, heavy: ((za.numberMatched || 0) + (ge.numberMatched || 0)) / n, t: ts ? new Date(ts) : null };
  }

  // ---- Baustellen anderer Städte (offene Daten, über den eigenen Server)
  async function baustellen() {
    if (hhArt() || A.m === 'de' || !window.staucastBaustellen) return null;
    const d = await window.staucastBaustellen(), um = mitte(), weit = Math.max(5, A.r);
    for (const s of Object.values(d?.staedte || {})) {
      const bs = s.baustellen.filter(x => abstand(um, x.p) < weit);
      if (!bs.length) continue;
      const voll = bs.filter(x => x.voll);
      return { n: bs.length, voll: voll.length, top: voll.slice(0, 3), weit, quelle: s.quelle };
    }
    return null;
  }

  // ---- Wetter jetzt und in den nächsten Stunden
  // Ortsname für die Kartenmitte (eigener Server), z. B. "Kassel"
  async function ortsname(m) {
    try {
      const d = await (await fetch(`${TR}/reverse-geocode?place=${m[0].toFixed(3)},${m[1].toFixed(3)}`)).json();
      const ar = d?.[0]?.areas || [], a = ar.find(x => x.default) || ar.filter(x => x.adminLevel >= 6 && x.adminLevel <= 8).pop();
      return a ? a.name : 'Kartenmitte';
    } catch (e) { return 'Kartenmitte' }
  }
  // Deutschland: Durchschnitt aus den 40 Städten (Bright Sky, vom eigenen Server alle 30 Minuten geholt)
  async function weatherDE() {
    const d = await rangliste(), W = Object.values(d.wetter || {}).filter(w => w.jetzt);
    if (!W.length) throw new Error('leer');
    const zahl = {}; for (const w of W) zahl[w.jetzt] = (zahl[w.jetzt] || 0) + 1;
    const T = W.map(w => w.temp).filter(x => x != null), temp = T.length ? T.reduce((a, b) => a + b, 0) / T.length : null;
    const kind = Object.entries(zahl).sort((a, b) => b[1] - a[1])[0][0], nass = (zahl.nass || 0) + (zahl.schnee || 0);
    const icons = {}; for (const w of W) if (w.icon) icons[w.icon] = (icons[w.icon] || 0) + 1;
    const frost = W.filter(w => w.temp != null && w.temp <= 1).length, glattN = W.filter(w => w.temp != null && w.temp <= 1 && (w.jetzt === 'nass' || w.jetzt === 'schnee')).length;
    return { de: true, n: W.length, zahl, kind, temp, tmin: T.length ? Math.min(...T) : null, tmax: T.length ? Math.max(...T) : null, wetNow: nass > W.length / 2, next: [], warn: [], frost, glattN,
      icon: Object.entries(icons).sort((a, b) => b[1] - a[1])[0]?.[0], ort: `Ø ${W.length} Städte` };
  }
  async function weather() {
    if (A.m === 'de') return weatherDE();
    const now = new Date(), tomorrow = new Date(now.getTime() + 864e5);
    // Ort auf etwa 1 km runden: Bright Sky erfährt nie den genauen Standort
    const m = mitte(), lat = m[0].toFixed(2), lon = m[1].toFixed(2);
    const [cur, fc, al] = await Promise.all([
      fetch(`${BS}/current_weather?lat=${lat}&lon=${lon}`).then(r => r.json()),
      fetch(`${BS}/weather?lat=${lat}&lon=${lon}&date=${day(now)}&last_date=${day(tomorrow)}&tz=Europe/Berlin`).then(r => r.json()),
      // amtliche Warnungen des DWD für diesen Ort (Unwetter, Glätte, Frost, Sturm …)
      fetch(`${BS}/alerts?lat=${lat}&lon=${lon}`).then(r => r.ok ? r.json() : { alerts: [] }).catch(() => ({ alerts: [] }))]);
    const w = cur.weather || {}, kind = wxKind(w.precipitation_60, w.condition, w.temperature);
    const next = (fc.weather || []).filter(x => { const t = Date.parse(x.timestamp); return t > now.getTime() && t <= now.getTime() + 8 * 3600e3 })
      .map(x => ({ t: new Date(x.timestamp), kind: wxKind(x.precipitation, x.condition, x.temperature), temp: x.temperature, p: x.precipitation || 0, cond: x.condition, icon: x.icon, rh: x.relative_humidity, tau: x.dew_point }));
    const wetNow = kind === 'nass' || kind === 'schnee';
    const change = next.find(x => wetNow ? (x.kind !== 'nass' && x.kind !== 'schnee') : (x.kind === 'nass' || x.kind === 'schnee'));
    const warn = (al.alerts || []).filter(a => !a.expires || Date.parse(a.expires) > now.getTime())
      .sort((a, b) => SEV.indexOf(b.severity) - SEV.indexOf(a.severity));
    // Glättegefahr selbst abschätzen: um 0 °C und nass, oder Frost bei feuchter Luft (Reif)
    const jetztH = { t: now, temp: w.temperature, p: w.precipitation_60 || 0, rh: w.relative_humidity };
    const glatt = [jetztH, ...next].find(x => x.temp != null && ((x.temp <= 1 && x.p >= .1) || (x.temp <= 0 && (x.rh ?? 0) >= 90)));
    const tmin = Math.min(...[jetztH, ...next].map(x => x.temp).filter(x => x != null));
    return { kind, temp: w.temperature, change, wetNow, next, warn, glatt, tmin, wind: w.wind_gust_speed_10 ?? w.wind_speed_10, icon: w.icon, ort: A.m === 'de' ? await ortsname(m) : A.m === 'hh' ? 'Hamburg' : A.m === 'ich' ? 'bei dir' : A.name };
  }

  // ---- Fußball heute
  async function events() {
    if (!window.HHEvents) return [];
    const now = new Date(), list = await HHEvents.list();
    return list.filter(e => e.kickoff.toDateString() === now.toDateString() || (now >= e.from && now <= e.to));
  }

  // ---- Darstellung
  const TONE = { ok: '#2ea836', mid: '#f39200', bad: '#e4002b', none: '#7f8791' };
  const WXN = { trocken: 'trocken', nass: 'Regen', schnee: 'Schnee oder Glätte', hitze: 'heiß' };
  function row(id, ic, title, value, tone, detail, act) {
    return `<div class="j-row" style="--tone:${TONE[tone]}"><button type="button" class="j-h" data-act="${act || ''}"${act ? '' : ' disabled'}>` +
      `<span class="j-ic" aria-hidden="true">${ic}</span><span class="j-t">${title}</span><span class="j-v">${value}</span></button>` +
      (detail ? `<div class="j-d" id="jd-${id}">${detail}</div>` : '') + `</div>`;
  }
  const SEV = ['minor', 'moderate', 'severe', 'extreme'];
  const SEVC = { minor: '#f2c400', moderate: '#f39200', severe: '#e4002b', extreme: '#a0006e' };
  const SEVN = { minor: 'Warnung', moderate: 'Markante Warnung', severe: 'Unwetterwarnung', extreme: 'Extreme Unwetterwarnung' };
  const GLATT = /GLÄTTE|GLATTEIS|SCHNEE|EISREGEN|REIF/i;
  const EV = s => String(s || '').toLowerCase().replace(/(^|[\s-])\S/g, c => c.toUpperCase());
  const WXI = { 'clear-day': '☀️', 'clear-night': '🌙', 'partly-cloudy-day': '⛅', 'partly-cloudy-night': '☁️', cloudy: '☁️', fog: '🌫', wind: '💨', rain: '🌧', sleet: '🌨', snow: '❄️', hail: '🌨', thunderstorm: '⛈' };
  function wetter(now) {
    const w = S.wx;
    if (!w) return row('wx', '🌤', 'Wetter', 'lädt …', 'none');
    if (w.err) return row('wx', '🌤', 'Wetter', 'nicht erreichbar', 'none');
    const ic = WXI[w.icon] || (w.kind === 'schnee' ? '❄️' : w.kind === 'nass' ? '🌧' : '🌤');
    // kompakte Ansicht: eine Zeile wie die anderen, Warnung als ⚠ dahinter
    const kurz = row('wxk', ic, 'Wetter', `${w.temp != null ? Math.round(w.temp) + ' °C, ' : ''}${WXN[w.kind]}${(w.warn || []).length ? ' ⚠' : ''}`,
      (w.warn || []).some(a => SEV.indexOf(a.severity) >= 2) ? 'bad' : w.kind === 'trocken' ? 'ok' : w.kind === 'schnee' ? 'bad' : 'mid', '', 'mehr').replace('class="j-row"', 'class="j-row j-k"');
    if (w.de) {
      const z = w.zahl, teile = [['nass', 'Regen'], ['schnee', 'Schnee'], ['trocken', 'trocken'], ['hitze', 'Hitze']].filter(([k]) => z[k]).map(([k, n]) => `${n} in ${z[k]}`);
      const dd = `Durchschnitt aus ${w.n} Städten: ${teile.join(', ')} ${w.n === 1 ? 'Stadt' : 'Städten'}.` + (w.tmin != null ? ` Zwischen ${Math.round(w.tmin)} und ${Math.round(w.tmax)} °C.` : '');
      const tone = w.kind === 'trocken' ? 'ok' : w.kind === 'schnee' ? 'bad' : 'mid';
      const sw = w.glattN || w.frost ? row('sw', '🛣', 'Straßenwetter', w.glattN ? `Glätte in ${w.glattN} ${w.glattN === 1 ? 'Stadt' : 'Städten'}` : `Frost in ${w.frost} ${w.frost === 1 ? 'Stadt' : 'Städten'}`, w.glattN ? 'bad' : 'mid',
        w.glattN ? 'Nass bei 1 °C oder kälter: Brücken und Radwege zuerst glatt (Schätzung). Amtliche Warnungen siehst du, wenn du eine Stadt wählst.' : 'Um 0 °C, aber gerade trocken.', '') : '';
      return kurz + `<div class="j-row j-wx" style="--tone:${TONE[tone]}"><div class="j-wtop"><span class="j-wic" aria-hidden="true">${ic}</span>` +
        `<span class="j-wt"><b>${w.temp != null ? 'Ø ' + Math.round(w.temp) + ' °C' : ''}</b><span>${WXN[w.kind]} · ${esc(w.ort)}</span></span>` +
        `<button type="button" class="j-radar${o.radarOn && o.radarOn() ? ' an' : ''}" title="Regenradar auf der Karte">Radar</button></div><div class="j-d">${dd}</div></div>` + sw;
    }
    let d = w.change ? (w.wetNow ? `${w.kind === 'schnee' ? 'Schnee' : 'Regen'} bis etwa ${hm(w.change.t)} Uhr.` : `Ab etwa ${hm(w.change.t)} Uhr ${w.change.kind === 'schnee' ? 'Schnee oder Glätte' : 'Regen'}.`)
      : w.wetNow ? 'Bleibt nass.' : 'Bleibt trocken.';
    if (w.wind != null && w.wind >= 50) d += ` Böen bis ${Math.round(w.wind)} km/h.`;
    // was Regen oder Schnee um diese Zeit üblicherweise für Bus und Bahn in Hamburg bedeutet
    const bad = w.wetNow ? w.kind : w.change && !w.wetNow ? w.change.kind : null;
    if (bad && H && hhArt()) {
      const t = w.wetNow ? now : w.change.t, a = usualLate(cellOf(bad, t)), b = usualLate(cellOf('trocken', t));
      if (a != null && b != null) d += ` Dann meist ${pc(a)} Bahnen und Busse zu spät (trocken ${pc(b)}).`;
    }
    const leiste = (w.next || []).slice(0, 8).map(x => `<span class="j-wh${x.kind === 'nass' || x.kind === 'schnee' ? ' nass' : ''}"><small>${x.t.getHours()}</small><i>${WXI[x.icon] || '·'}</i><b>${x.temp != null ? Math.round(x.temp) + '°' : ''}</b><small>${x.p >= .1 ? x.p.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : ''}</small></span>`).join('');
    const tone = w.kind === 'trocken' ? 'ok' : w.kind === 'hitze' ? 'mid' : w.kind === 'schnee' ? 'bad' : 'mid';
    // amtliche Warnungen
    const warn = (w.warn || []).slice(0, 3).map(a => `<button type="button" class="j-warn" style="--wc:${SEVC[a.severity] || SEVC.minor}" title="${esc(a.description_de || '')}">` +
      `<b>⚠ ${esc(SEVN[a.severity] || 'Warnung')} vor ${esc(EV(a.event_de))}</b>` +
      `<span>${a.onset && Date.parse(a.onset) > Date.now() ? 'ab ' + hm(new Date(a.onset)) + ' Uhr, ' : ''}${a.expires ? 'bis ' + new Date(a.expires).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) + ' Uhr' : ''}</span></button>`).join('');
    // Straßenwetter: nur im Winterhalbjahr bzw. wenn es kalt wird
    const amtGlatt = (w.warn || []).find(a => GLATT.test(a.event_de || ''));
    let strasse = '';
    if (w.glatt || amtGlatt) {
      const v = amtGlatt ? 'Glätte-Warnung' : w.glatt.t <= now ? 'Glättegefahr' : `Glätte ab ${hm(w.glatt.t)}`;
      const dd = `Tiefstwert <b>${Math.round(w.tmin)} °C</b>.` + (amtGlatt ? ` Amtliche Warnung vor ${esc(EV(amtGlatt.event_de))}.` : w.glatt ? ' Nässe um 0 °C: Brücken und Radwege zuerst glatt (Schätzung).' : '');
      strasse = row('sw', '🛣', 'Straßenwetter', v, amtGlatt || (w.glatt && w.glatt.t <= now) ? 'bad' : w.glatt ? 'mid' : 'ok', dd, '');
    }
    return kurz + (warn ? `<div class="j-warns">${warn}</div>` : '') + `<div class="j-row j-wx" style="--tone:${TONE[tone]}"><div class="j-wtop"><span class="j-wic" aria-hidden="true">${ic}</span>` +
      `<span class="j-wt"><b>${w.temp != null ? Math.round(w.temp) + ' °C' : ''}</b><span>${WXN[w.kind]}${w.ort ? ' · ' + esc(w.ort) : ''}</span></span>` +
      `<button type="button" class="j-radar${o.radarOn && o.radarOn() ? ' an' : ''}" title="Regenradar auf der Karte">Radar</button></div>` +
      (leiste ? `<div class="j-wl" aria-label="Die nächsten Stunden">${leiste}</div>` : '') + `<div class="j-d">${d}</div></div>` + strasse;
  }
  function render() {
    const now = new Date(), wx = S.wx && !S.wx.err ? S.wx.kind : 'trocken', c = cellOf(wx, now);
    let h = wetter(now);
    // Bus und Bahn
    const tr = S.tr;
    if (!tr) h += row('tr', '🚌', 'Bus und Bahn', 'lädt …', 'none');
    else if (tr.err) h += row('tr', '🚌', 'Bus und Bahn', tr.err === 'kein Standort' ? 'Standort fehlt' : 'nicht erreichbar', 'none', tr.err === 'kein Standort' ? 'Dein Standort ist nicht freigegeben. Wähle oben ein anderes Gebiet oder erlaube den Standort im Browser.' : '');
    else {
      const share = tr.n ? tr.late / tr.n : 0, us = usualLate(c);
      const tone = share < .1 ? 'ok' : share < .2 ? 'mid' : 'bad';
      let d = tr.de ? `${num(tr.late)} von ${num(tr.n)} Fahrten in ${tr.de} Städten ab 3 min zu spät, im Schnitt ${tr.avg.toLocaleString('de-DE', { maximumFractionDigits: 1 })} min Verspätung je Fahrt. Busse, Straßenbahnen, U- und S-Bahnen, gemessen alle 5 Minuten. <a href="rangliste.html">Zur Rangliste</a>`
        : `${num(tr.late)} von ${num(tr.n)} Fahrten ab 3 min zu spät` + (tr.late ? `, im Schnitt ${Math.round(tr.avg)} min` : '') + (us != null && A.m === 'hh' ? `. Sonst um diese Zeit ${pc(us)}.` : '.');
      if (tr.de && tr.worst.length) d += `<div class="j-lines">Am spätesten: ${tr.worst.map(p => `<span class="j-line" style="cursor:default">${o.badge(p.line, p.k, p.col)} ${esc(p.stadt)} +${Math.round(p.d)}</span>`).join(' ')}</div>`;
      else if (tr.worst.length) d += `<div class="j-lines">Am spätesten: ${tr.worst.map(p => `<button type="button" class="j-line" data-line="${esc(p.line)}" title="Linie ${esc(p.line)} auf der Karte zeigen">${o.badge(p.line, p.k, p.col)} +${Math.round(p.d / p.n)}</button>`).join('')}</div>`;
      h += row('tr', '🚌', 'Bus und Bahn', tr.late ? `${pc(share)} zu spät` : 'alle pünktlich', tone, d, 'late');
    }
    // Straße (Verkehrslage gibt es nur für Hamburg)
    const rd = S.rd;
    if (rd && rd.skip) {}
    else if (!rd) h += row('rd', '🚗', 'Straße', 'lädt …', 'none');
    else if (rd.err) {
      // Stadt Hamburg liefert keine Live-Daten: typischen Wert um diese Zeit zeigen (eigene Messungen)
      const us = hhArt() ? usualShare(c) : null;
      h += us != null ? row('rd', '🚗', 'Straße', `sonst ${pc(us)} dicht`, 'none', `Die Stadt Hamburg liefert gerade keine Live-Verkehrslage. Sonst sind um diese Zeit ${pc(us)} der gemessenen Straßenabschnitte dicht oder gestaut (eigene Messungen). Auf der Karte siehst du so lange, wo es um diese Zeit oft dicht ist.`, 'traffic')
        : row('rd', '🚗', 'Straße', 'gerade keine Daten', 'none', 'Die Verkehrslage ist gerade nicht erreichbar.');
    }
    else {
      const us = rd.stadt ? null : usualShare(c), ratio = us ? rd.share / us : null;
      const value = `${pc(rd.share)} dicht` + (ratio == null ? '' : ratio > 1.15 ? ' ↑' : ratio < .87 ? ' ↓' : '');
      const tone = ratio == null ? 'mid' : ratio > 1.15 ? 'bad' : ratio < .87 ? 'ok' : 'mid';
      let d = (rd.stadt ? `${rd.n} gemessene Abschnitte der Hauptstraßen in ${esc(rd.stadt)}, davon ${pc1(rd.heavy)} zäh oder gestaut. <span style="opacity:.7">Quelle: ${esc(rd.quelle)}</span>` : `${pc(rd.share)} der gemessenen Straßenabschnitte mit dichtem Verkehr oder Stau. Richtig zäh oder gestaut sind davon ${pc1(rd.heavy)}.`) + (us ? ` Sonst um diese Zeit ${pc(us)}${ratio > 1.15 ? ', also mehr' : ratio < .87 ? ', also weniger' : ''}.` : '');
      h += row('rd', '🚗', 'Straße', value, tone, d, 'traffic');
    }
    // Autobahn: Staus und Sperrungen in der Nähe (Autobahn GmbH, über den eigenen Server)
    const AB = window.staucastAutobahn; let d0;
    if (AB && AB.meldungen) {
      const um = A.m === 'de' ? null : mitte(), weit = Math.max(25, A.r * 2);
      const nah = AB.meldungen.filter(m => m.art !== 'meldung' && (!um || m.g.some(p => abstand(um, p) < weit)));
      const st = nah.filter(m => m.art === 'stau' || m.art === 'gesperrt'), maxV = Math.max(0, ...nah.map(m => m.verlust || 0));
      const value = !nah.length ? 'frei' : st.length ? `${st.length} ${st.length === 1 ? 'Stau' : 'Staus'}` : `${nah.length}× stockend`;
      const tone = !nah.length ? 'ok' : maxV >= 15 || st.length >= 3 ? 'bad' : 'mid';
      const ART = { stau: 'Stau', stockend: 'stockend', gesperrt: 'gesperrt' };
      const zz = a => nah.filter(m => m.art === a).length;
      if (A.m === 'de' && nah.length) d0 = `Auf allen Autobahnen: ${[[zz('stau'), 'Staus'], [zz('stockend'), '× stockend'], [zz('gesperrt'), ' Sperrungen']].filter(x => x[0]).map(x => x[0] + (x[1].startsWith('×') ? '' : ' ') + x[1].trim()).join(', ')}. Am längsten:<br>`;
      else d0 = '';
      let d = d0 + (!nah.length ? (A.m === 'de' ? 'Gerade keine Staus auf den Autobahnen gemeldet.' : `Im Umkreis von ${weit} km gerade keine Staus gemeldet.`)
        : nah.slice(0, 3).map(m => `<b>${esc(m.road)}</b> ${esc(m.titel)}${m.richtung ? ` (${esc(m.richtung)})` : ''}: ${ART[m.art]}${m.verlust ? `, <b>+${m.verlust} min</b>` : ''}`).join('<br>')
          + (nah.length > 3 ? `<br>und ${nah.length - 3} weitere.` : '') + (A.m === 'de' ? '' : ` <span style="opacity:.7">Umkreis ${weit} km.</span>`));
      h += row('ab', '🛣️', 'Autobahn', value, tone, d, 'autobahn');
    }
    // Baustellen in der Stadt (andere Städte; Hamburg hat eigene Ebene)
    const sb = S.sb;
    if (sb && sb.n) {
      const tone = sb.voll >= 5 ? 'bad' : sb.voll ? 'mid' : 'ok';
      const d = `${sb.voll ? `${sb.voll} mit Vollsperrung, z. B. ` + sb.top.map(x => `<b>${esc(x.titel)}</b>`).join(', ') + '. ' : ''}Umkreis ${sb.weit} km. <span style="opacity:.7">Quelle: ${esc(sb.quelle)}</span>`;
      h += row('sb', '🚧', 'Baustellen', `${sb.n} im Umkreis`, tone, d, 'baustellen');
    }
    // Fußball heute
    for (const e of hhArt() ? S.ev || [] : []) {
      const live = now >= e.from && now <= e.to;
      h += row('ev', '⚽', esc(e.title), live ? 'jetzt' : `${hm(e.kickoff)} Uhr`, live ? 'bad' : 'mid',
        `${esc(e.venue)}: ${hm(e.from)}–${hm(e.to)} Uhr viel Verkehr um ${esc(e.area)}.`, 'ev');
    }
    const st = [S.tr?.t, S.rd?.t].filter(Boolean);
    el.querySelector('.j-rows').innerHTML = h;
    el.querySelector('.j-time').textContent = st.length ? 'Stand ' + hm(st[0]) : '';
  }

  el.innerHTML = `<div class="j-head"><button type="button" class="j-area" aria-expanded="false" title="Gebiet wählen"><b class="j-name"></b><span aria-hidden="true">▾</span></button><span class="j-time"></span><button type="button" class="j-min" aria-expanded="true" title="Nur die Übersicht zeigen">Weniger</button></div>` +
    `<div class="j-sel" hidden><div class="j-seg">${[['hh', 'Hamburg'], ['ich', 'Um mich'], ['ort', 'Ort …'], ['de', 'Deutschland']].map(([m, n]) => `<button type="button" data-m="${m}">${n}</button>`).join('')}</div>` +
    `<form class="j-ort" hidden><input type="search" placeholder="Ort oder Adresse in Deutschland" aria-label="Ort oder Adresse"><button type="submit">Suchen</button></form><div class="j-hits"></div>` +
    `<div class="j-rad" hidden><span>Umkreis</span>${RADIEN.map(r => `<button type="button" data-r="${r}">${r} km</button>`).join('')}</div></div><div class="j-rows"></div>`;
  function kopf() {
    el.querySelector('.j-name').textContent = gebietName() + ' jetzt';
    el.querySelectorAll('.j-seg button').forEach(b => b.classList.toggle('an', b.dataset.m === A.m));
    el.querySelectorAll('.j-rad button').forEach(b => b.classList.toggle('an', +b.dataset.r === A.r));
    el.querySelector('.j-rad').hidden = !(A.m === 'ich' || A.m === 'ort');
  }
  // erst die Karte zum Gebiet bewegen, dann laden (das Wetter für Deutschland gilt der Kartenmitte)
  function neu(still) { merken(); kopf(); o.onArea && o.onArea({ m: A.m, r: A.r, c: A.c, name: A.name, still }); S.tr = null; S.rd = null; S.sb = null; run('rd', road); run('sb', baustellen); render(); run('tr', transit); run('wx', weather) }
  function ichHolen() {
    if (!navigator.geolocation) { A.c = null; neu(); return }
    S.tr = null; render();
    navigator.geolocation.getCurrentPosition(p => { A.c = [p.coords.latitude, p.coords.longitude]; neu() },
      () => { A.c = null; S.tr = { err: 'kein Standort' }; render() }, { enableHighAccuracy: false, maximumAge: 120e3, timeout: 15000 });
  }
  async function ortSuchen(q) {
    const hits = el.querySelector('.j-hits'); hits.textContent = 'sucht …';
    try {
      const d = await (await fetch(`${TR}/geocode?text=${encodeURIComponent(q)}&language=de`)).json();
      const de = (d || []).filter(x => x.lat > 47.2 && x.lat < 55.1 && x.lon > 5.8 && x.lon < 15.1).slice(0, 5);
      hits.innerHTML = de.length ? de.map((x, i) => `<button type="button" data-i="${i}">${esc(x.name)}${x.areas?.length ? ` <small>${esc((x.areas.find(a => a.default) || x.areas[x.areas.length - 1] || {}).name || '')}</small>` : ''}</button>`).join('') : 'Nichts gefunden.';
      hits.onclick = e => { const b = e.target.closest('button'); if (!b) return; const x = de[+b.dataset.i]; A = { m: 'ort', r: A.r, c: [x.lat, x.lon], name: x.name }; hits.textContent = ''; el.querySelector('.j-ort').hidden = true; zu(); neu() };
    } catch (e) { hits.textContent = 'Suche gerade nicht möglich.' }
  }
  const zu = () => { el.querySelector('.j-sel').hidden = true; el.querySelector('.j-area').setAttribute('aria-expanded', 'false') };
  el.querySelector('.j-ort').addEventListener('submit', e => { e.preventDefault(); const q = e.target.querySelector('input').value.trim(); if (q) ortSuchen(q) });
  kopf();
  el.addEventListener('click', e => {
    if (e.target.closest('.j-area')) { const s = el.querySelector('.j-sel'); s.hidden = !s.hidden; e.target.closest('.j-area').setAttribute('aria-expanded', String(!s.hidden)); if (el.classList.contains('min') && !s.hidden) el.querySelector('.j-min').click(); return }
    const sm = e.target.closest('.j-seg button');
    if (sm) {
      const m = sm.dataset.m;
      if (m === 'ort') { const f = el.querySelector('.j-ort'); f.hidden = false; f.querySelector('input').focus(); el.querySelectorAll('.j-seg button').forEach(b => b.classList.toggle('an', b === sm)); el.querySelector('.j-rad').hidden = false; return }
      el.querySelector('.j-ort').hidden = true; el.querySelector('.j-hits').textContent = '';
      A = { m, r: A.r }; if (m === 'ich') { kopf(); ichHolen() } else neu();
      if (m !== 'ich') zu();
      return;
    }
    const sr = e.target.closest('.j-rad button');
    if (sr) { A.r = +sr.dataset.r; if (A.m === 'ich' || A.m === 'ort') neu(); else kopf(); return }
    if (e.target.closest('.j-radar')) { o.onRadar && o.onRadar(); render(); return }
    if (e.target.closest('.j-warn')) { o.onWarn && o.onWarn(); return }
    const ln = e.target.closest('.j-line'); if (ln) { o.onLine && o.onLine(ln.dataset.line); return }
    const h = e.target.closest('.j-h');
    if (e.target.closest('.j-min') || h?.dataset.act === 'mehr') {
      const m = el.classList.toggle('min'), b = el.querySelector('.j-min'); b.textContent = m ? 'Details' : 'Weniger'; b.title = m ? 'Mehr Details zeigen' : 'Nur die Übersicht zeigen'; b.setAttribute('aria-expanded', String(!m));
      if (e.isTrusted) try { localStorage.setItem('staucast.jetzt-details', m ? '0' : '1') } catch (x) {}
      return;
    }
    if (!h) return;
    const a = h.dataset.act;
    if (a === 'late') o.onLate && o.onLate();
    else if (a === 'traffic') o.onTraffic && o.onTraffic();
    else if (a === 'autobahn') o.onAutobahn && o.onAutobahn();
    else if (a === 'baustellen') o.onBaustellen && o.onBaustellen();
    else if (a === 'ev') { const ev = (S.ev || [])[0]; ev && o.onPlace && o.onPlace(ev.ll) }
  });

  const run = (key, fn) => fn().then(v => S[key] = v, e => S[key] = { err: e.message || true }).then(render);
  const visible = () => document.visibilityState !== 'hidden';
  hP.then(render);
  window.addEventListener('staucast:autobahn', () => render());
  if (A.m === 'ich') ichHolen(); else run('tr', transit);
  run('rd', road); run('wx', weather); run('ev', events); run('sb', baustellen);
  if (A.m !== 'hh') setTimeout(() => o.onArea && o.onArea({ m: A.m, r: A.r, c: A.c, name: A.name }), 0);
  setInterval(() => visible() && run('tr', transit), 3 * 60e3);
  setInterval(() => visible() && run('rd', road), 5 * 60e3);
  setInterval(() => visible() && run('wx', weather), 15 * 60e3);
  setInterval(() => visible() && run('ev', events), 15 * 60e3);
  document.addEventListener('visibilitychange', () => { if (visible() && S.tr?.t && Date.now() - S.tr.t > 3 * 60e3) { run('tr', transit); run('rd', road) } });
  // bei "Deutschland" folgt das Wetter der Kartenmitte
  // Karte woandershin geschoben: das Gebiet folgt (weit genug weg), herausgezoomt wird es ganz Deutschland
  let kw, folgt = 0; const kartenWetter = () => {
    clearTimeout(kw); kw = setTimeout(async () => {
      if (!o.center || !o.zoom) { if (A.m === 'de') run('wx', weather); return }
      const c = o.center(), z = o.zoom(), nr = ++folgt;
      if (A.m === 'de') {
        if (z < 10) { run('wx', weather); return }
        if (inHH(c)) { A = { m: 'hh', r: A.r }; neu(true); return }
        const name = await ortsname(c); if (nr !== folgt) return;
        A = { m: 'ort', r: A.r, c, name }; neu(true); return;
      }
      if (A.m === 'ich' && !A.c) return;
      if (z <= 7) { A = { m: 'de', r: A.r }; neu(true); return }
      if (A.m === 'hh' ? inHH(c) : abstand(mitte(), c) < 1.5) return;
      if (inHH(c)) { if (A.m !== 'hh') { A = { m: 'hh', r: A.r }; neu(true) } return }
      const name = await ortsname(c); if (nr !== folgt) return;
      A = { m: 'ort', r: A.r, c, name }; neu(true);
    }, 100) };
  // Stadtwahl oben: Gebiet übernehmen (bei "Mein Standort" kommt die Position gleich mit)
  window.addEventListener('staucast:gebiet', e => { const a = e.detail; e.preventDefault(); zu();
    A = a.m === 'ort' ? { m: 'ort', r: a.r || A.r, c: a.c, name: a.name } : { m: a.m, r: a.r || A.r, c: a.c };
    if (A.m === 'ich' && !A.c) { kopf(); ichHolen() } else neu() });
  return { render, kartenWetter };
};

// "Hamburg jetzt": schwebender Kasten auf der Live-Karte. Wie läuft es gerade in ganz Hamburg?
// Bus und Bahn (Transitous, ganz Hamburg), Straße (Verkehrslage der Stadt), Wetter (DWD über Bright Sky),
// Fußball heute (OpenLigaDB). Vergleich mit "üblich" aus der eigenen Auswertung (data/heatmap.json).
//   HHJetzt(el, {catOf, badge, onLate(), onLine(line), onTraffic(), onPlace(ll)})
window.HHJetzt = function (el, o) {
  const TR = 'https://api.transitous.org/api/v1';
  const VL = 'https://api.hamburg.de/datasets/v1/verkehrslage/collections/verkehrslage/items';
  const BS = 'https://api.brightsky.dev';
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
  const tband = t => { const h = t.getHours(); return h >= 6 && h < 9 ? 'frueh' : h >= 9 && h < 15 ? 'tag' : h >= 15 && h < 19 ? 'abend' : 'nacht' };
  const dtype = t => { const s = day(t); if (t.getDay() % 6 === 0 || H?.holidays?.includes(s)) return 'wochenende'; return H?.school?.includes(s) ? 'ferien' : 'werktag' };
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

  // ---- Bus und Bahn in ganz Hamburg (gleiche Regeln wie die Karte: keine Fahrten ohne Linie, keine Geisterfahrten)
  async function transit() {
    const now = Date.now(), q = new URLSearchParams({ zoom: 10, min: '53.39,9.73', max: '53.74,10.33', startTime: new Date(now - 120e3).toISOString(), endTime: new Date(now + 30e3).toISOString() });
    const r = await fetch(`${TR}/map/trips?${q}`); if (!r.ok) throw new Error(r.status);
    const d = await r.json(), seen = new Set(), per = {}; let n = 0, late = 0, sum = 0;
    for (const x of d) {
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
    const get = async k => { const r = await fetch(`${VL}?f=json&limit=1&skipGeometry=true${k ? '&zustandsklasse=' + encodeURIComponent(k) : ''}`); if (!r.ok) throw new Error(r.status); return r.json() };
    // Gesamtzahl mitzählen: die Stadt liefert Abschnitte teils doppelt, daher Anteile statt Stückzahlen
    const [all, di, za, ge] = await Promise.all(['', 'dicht', 'zäh', 'gestaut'].map(get));
    const ts = di.features?.[0]?.properties?.zeitstempel, n = all.numberMatched || 0;
    if (!n) throw new Error('leer');
    return { share: ((di.numberMatched || 0) + (za.numberMatched || 0) + (ge.numberMatched || 0)) / n, heavy: ((za.numberMatched || 0) + (ge.numberMatched || 0)) / n, t: ts ? new Date(ts) : null };
  }

  // ---- Wetter jetzt und in den nächsten Stunden
  async function weather() {
    const now = new Date(), tomorrow = new Date(now.getTime() + 864e5);
    const [cur, fc] = await Promise.all([
      fetch(`${BS}/current_weather?lat=53.55&lon=9.99`).then(r => r.json()),
      fetch(`${BS}/weather?lat=53.55&lon=9.99&date=${day(now)}&last_date=${day(tomorrow)}&tz=Europe/Berlin`).then(r => r.json())]);
    const w = cur.weather || {}, kind = wxKind(w.precipitation_60, w.condition, w.temperature);
    const next = (fc.weather || []).filter(x => { const t = Date.parse(x.timestamp); return t > now.getTime() && t <= now.getTime() + 8 * 3600e3 })
      .map(x => ({ t: new Date(x.timestamp), kind: wxKind(x.precipitation, x.condition, x.temperature) }));
    const wetNow = kind === 'nass' || kind === 'schnee';
    const change = next.find(x => wetNow ? (x.kind !== 'nass' && x.kind !== 'schnee') : (x.kind === 'nass' || x.kind === 'schnee'));
    return { kind, temp: w.temperature, change, wetNow };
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
  function render() {
    const now = new Date(), wx = S.wx && !S.wx.err ? S.wx.kind : 'trocken', c = cellOf(wx, now);
    let h = '';
    // Bus und Bahn
    const tr = S.tr;
    if (!tr) h += row('tr', '🚌', 'Bus und Bahn', 'lädt …', 'none');
    else if (tr.err) h += row('tr', '🚌', 'Bus und Bahn', 'nicht erreichbar', 'none');
    else {
      const share = tr.n ? tr.late / tr.n : 0, us = usualLate(c);
      const tone = share < .1 ? 'ok' : share < .2 ? 'mid' : 'bad';
      let d = `${num(tr.late)} von ${num(tr.n)} Fahrten in Hamburg sind gerade mindestens 3 min zu spät (${pc(share)})` + (tr.late ? `, im Schnitt <b>${Math.round(tr.avg)} min</b>` : '') + '.';
      if (us != null) d += ` Sonst um diese Zeit: ${pc(us)}.`;
      if (tr.worst.length) d += `<div class="j-lines">Am meisten Verspätung: ${tr.worst.map(p => `<button type="button" class="j-line" data-line="${esc(p.line)}" title="Linie ${esc(p.line)} auf der Karte zeigen">${o.badge(p.line, p.k, p.col)} +${Math.round(p.d / p.n)}</button>`).join('')}</div>`;
      h += row('tr', '🚌', 'Bus und Bahn', tr.late ? `${num(tr.late)} zu spät` : 'alle pünktlich', tone, d, 'late');
    }
    // Straße
    const rd = S.rd;
    if (!rd) h += row('rd', '🚗', 'Straße', 'lädt …', 'none');
    else if (rd.err) h += row('rd', '🚗', 'Straße', 'nicht erreichbar', 'none');
    else {
      const us = usualShare(c), ratio = us ? rd.share / us : null;
      const value = ratio == null ? `${pc(rd.share)} dicht bis gestaut` : ratio > 1.15 ? 'mehr Stau als üblich' : ratio < .87 ? 'weniger Stau als üblich' : 'wie üblich';
      const tone = ratio == null ? 'mid' : ratio > 1.15 ? 'bad' : ratio < .87 ? 'ok' : 'mid';
      let d = `Auf <b>${pc(rd.share)}</b> des erfassten Straßennetzes ist der Verkehr dicht oder steht, davon ${pc1(rd.heavy)} zäh oder gestaut.`;
      d += us ? ` Sonst um diese Zeit: ${pc(us)}.` : ' Den Vergleich mit sonst gibt es, sobald genug Messungen gesammelt sind.';
      h += row('rd', '🚗', 'Straße', value, tone, d, 'traffic');
    }
    // Wetter
    const w = S.wx;
    if (!w) h += row('wx', '🌤', 'Wetter', 'lädt …', 'none');
    else if (w.err) h += row('wx', '🌤', 'Wetter', 'nicht erreichbar', 'none');
    else {
      const ic = w.kind === 'schnee' ? '❄️' : w.kind === 'nass' ? '🌧' : w.kind === 'hitze' ? '☀️' : '🌤';
      const temp = w.temp != null ? `${Math.round(w.temp)} °C, ` : '';
      let d = w.change ? (w.wetNow ? `${w.kind === 'schnee' ? 'Schnee' : 'Regen'} bis etwa ${hm(w.change.t)} Uhr.` : `Ab etwa ${hm(w.change.t)} Uhr ${w.change.kind === 'schnee' ? 'Schnee oder Glätte' : 'Regen'}.`)
        : w.wetNow ? 'Die nächsten Stunden weiter nass.' : 'Die nächsten Stunden trocken.';
      // was Regen oder Schnee um diese Zeit üblicherweise für Bus und Bahn bedeutet
      const bad = w.wetNow ? w.kind : w.change && !w.wetNow ? w.change.kind : null;
      if (bad && H) {
        const t = w.wetNow ? now : w.change.t, a = usualLate(cellOf(bad, t)), b = usualLate(cellOf('trocken', t));
        if (a != null && b != null) d += ` Bei ${bad === 'schnee' ? 'Schnee' : 'Regen'} sind um diese Zeit üblicherweise ${pc(a)} der Fahrten verspätet, bei trockenem Wetter ${pc(b)}.`;
      }
      h += row('wx', ic, 'Wetter', temp + WXN[w.kind], w.kind === 'trocken' ? 'ok' : w.kind === 'hitze' ? 'mid' : w.kind === 'schnee' ? 'bad' : 'mid', d, '');
    }
    // Fußball heute
    for (const e of S.ev || []) {
      const live = now >= e.from && now <= e.to;
      h += row('ev', '⚽', esc(e.title), live ? 'jetzt' : `${hm(e.kickoff)} Uhr`, live ? 'bad' : 'mid',
        `${esc(e.venue)}. Etwa ${hm(e.from)} bis ${hm(e.to)} Uhr viel Verkehr rund um ${esc(e.area)}.`, 'ev');
    }
    const st = [S.tr?.t, S.rd?.t].filter(Boolean);
    el.querySelector('.j-rows').innerHTML = h;
    el.querySelector('.j-time').textContent = st.length ? 'Stand ' + hm(st[0]) : '';
  }

  el.innerHTML = `<div class="j-head"><b>Hamburg jetzt</b><span class="j-time"></span><button type="button" class="j-min" aria-expanded="true" title="Einklappen">–</button></div><div class="j-rows"></div>`;
  el.addEventListener('click', e => {
    const ln = e.target.closest('.j-line'); if (ln) { o.onLine && o.onLine(ln.dataset.line); return }
    if (e.target.closest('.j-min')) { const m = el.classList.toggle('min'), b = el.querySelector('.j-min'); b.textContent = m ? '+' : '–'; b.title = m ? 'Ausklappen' : 'Einklappen'; b.setAttribute('aria-expanded', String(!m)); return }
    const h = e.target.closest('.j-h'); if (!h) return;
    const a = h.dataset.act;
    if (a === 'late') o.onLate && o.onLate();
    else if (a === 'traffic') o.onTraffic && o.onTraffic();
    else if (a === 'ev') { const ev = (S.ev || [])[0]; ev && o.onPlace && o.onPlace(ev.ll) }
  });

  const run = (key, fn) => fn().then(v => S[key] = v, e => S[key] = { err: e.message || true }).then(render);
  const visible = () => document.visibilityState !== 'hidden';
  hP.then(render);
  run('tr', transit); run('rd', road); run('wx', weather); run('ev', events);
  setInterval(() => visible() && run('tr', transit), 3 * 60e3);
  setInterval(() => visible() && run('rd', road), 5 * 60e3);
  setInterval(() => visible() && run('wx', weather), 15 * 60e3);
  setInterval(() => visible() && run('ev', events), 15 * 60e3);
  document.addEventListener('visibilitychange', () => { if (visible() && S.tr?.t && Date.now() - S.tr.t > 3 * 60e3) { run('tr', transit); run('rd', road) } });
  return { render };
};

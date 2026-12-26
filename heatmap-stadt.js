// Heatmap für die 40 großen Städte außerhalb Hamburgs (Stadtwahl oben oder Karte verschoben).
// Bus und Bahn: eigene Messung auf motis.staucast.de (alle 5 Minuten, je Abschnitt zwischen zwei Halten).
// Rad-Unfälle: Unfallatlas der Statistischen Ämter (data/unfall-staedte/<stadt>.json).
// Autobahn: wo es im Umkreis wie oft staut (eigene Aufzeichnung alle 5 Minuten) und aktuelle Baustellen, beides Autobahn GmbH.
// Hamburg behält seine ausführliche Heatmap (heatmap.html), hier wird nur umgeschaltet.
(() => {
  const map = window.staucastKarte; if (!map) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, d = 0) => n == null || isNaN(n) ? '–' : n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
  const HEAT = ['#ffd166', '#f8961e', '#f3722c', '#e4002b', '#9b1520'];
  const heat = t => HEAT[Math.max(0, Math.min(HEAT.length - 1, Math.floor(t * HEAT.length)))];
  const min = s => (s >= 0 ? '+' : '−') + fmt(Math.abs(s) / 60, 1) + ' min';
  const datum = s => new Date(s).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  const WXN = { trocken: '☀️ trocken', nass: '🌧️ Regen', schnee: '❄️ Schnee', hitze: '🔥 Hitze' };
  const dist = (a, b) => Math.hypot((a[0] - b[0]) * 111, (a[1] - b[1]) * 111 * Math.cos(a[0] * Math.PI / 180));
  const inHH = c => c && c[0] > 53.39 && c[0] < 53.74 && c[1] > 9.73 && c[1] < 10.33;

  L.Popup.prototype.options.maxWidth = 260;  // schmaler, damit es neben dem Kasten links Platz hat
  map.createPane('stadt'); map.getPane('stadt').style.zIndex = 450;
  const rend = L.canvas({ pane: 'stadt', padding: .3 });
  const layer = L.layerGroup().addTo(map);
  const css = document.createElement('style');
  css.textContent = `body.fremd .leaflet-overlay-pane,body.fremd .leaflet-marker-pane{visibility:hidden}
    .hm-ort{border:1px solid rgba(255,255,255,.14);border-left:4px solid #e0a43a;border-radius:10px;padding:10px 12px;margin:10px 0 4px;font-size:14px;line-height:1.45}
    .hm-ort a,.hm-ort button.lk{color:inherit;font-weight:600;text-decoration:underline;background:none;border:0;padding:0;font:inherit;cursor:pointer}
    #stadtTeil .wxz{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin:8px 0}
    #stadtTeil .wxz div{border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:6px 8px;font-size:13px}
    #stadtTeil .wxz b{display:block;font-size:18px}`;
  document.head.appendChild(css);

  // Vorschau auf dem eigenen Rechner: Testdaten aus data/hm-test/
  const HM = location.hostname === 'localhost' ? 'data/hm-test/' : 'https://motis.staucast.de/daten/heatmap/';
  const AB = location.hostname === 'localhost' ? 'data/hm-test/autobahn-stadt/' : 'https://motis.staucast.de/daten/autobahn-stadt/';
  const SB = location.hostname === 'localhost' ? 'data/hm-test/stadtbaustellen.json' : 'https://motis.staucast.de/daten/stadtbaustellen.json';
  let sbP = null; const stadtBau = () => sbP || (sbP = fetch(SB, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null));
  const S = { slug: null, name: null, view: 'bus', bus: {}, unf: {}, ab: {}, verl: {} };
  // Linienverlauf je Abschnitt (linienverlauf.py, aus dem Fahrplan des eigenen Servers): statt gerader Striche
  // von Halt zu Halt folgt die Linie den Straßen und Gleisen
  const decode = t => { let i = 0, la = 0, lo = 0; const o = []; while (i < t.length) { for (let w = 0; w < 2; w++) { let sh = 0, r = 0, c; do { c = t.charCodeAt(i++) - 63; r |= (c & 31) << sh; sh += 5 } while (c >= 32); const v = (r & 1) ? ~(r >> 1) : (r >> 1); w ? lo += v : la += v } o.push([la / 1e5, lo / 1e5]) } return o };
  const meter = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));
  function verlauf(d, v) {
    if (!d || !v?.v || d._verlauf) return;
    d._verlauf = true;
    for (const x of d.abschnitte || []) {
      const k = v.v[`${x.a}|${x.b}|${x.art || ''}`]; if (!k || !x.g?.length) continue;
      let best = null, bd = 300;
      for (const c of k) { const m = meter(x.g[0], c); if (m < bd) { bd = m; best = c } }
      if (best) { const g = decode(best[2]); if (g.length >= 2) x.g = g }
    }
  }

  function lies() { try { return JSON.parse(localStorage.getItem('staucast.gebiet')) } catch (e) { return null } }
  function stadtZu(a) {
    const ST = window.StaucastStadtwahl?.STAEDTE || [];
    if (!a || a.m === 'hh' || a.m === 'ich' || a.m === 'de' || !a.c || inHH(a.c)) return null;
    const n = ST.map(s => ({ s, d: dist(a.c, [s[2], s[3]]) })).sort((x, y) => x.d - y.d)[0];
    return n ? { slug: n.s[1], name: n.s[0], ll: [n.s[2], n.s[3]], d: n.d, nah: n.d < 25 } : null;
  }

  // ---- Umschalten Hamburg / andere Stadt / Hinweis
  function zeige(a) {
    const box = $('hmOrt'), st = stadtZu(a);
    if (!a || a.m === 'hh' || (a.c && inHH(a.c)) || (a.m === 'ich' && !a.c)) { hamburg(); box.hidden = true; return }
    if (a.m === 'de') {
      hamburg(true);
      box.innerHTML = 'Die Heatmap gibt es für Hamburg und 39 weitere große Städte. Wähle oben eine Stadt oder schieb die Karte dorthin.';
      box.hidden = false; return;
    }
    if (!st.nah) {
      hamburg(true);
      box.innerHTML = `Für ${esc(a.name || 'diesen Ort')} messen wir noch nicht. Am nächsten liegt <button type="button" class="lk" data-stadt="${esc(st.slug)}">${esc(st.name)}</button> (${fmt(st.d)} km).`;
      box.hidden = false;
      box.querySelector('[data-stadt]').onclick = () => { const s = (window.StaucastStadtwahl.STAEDTE || []).find(x => x[1] === st.slug); window.StaucastStadtwahl.setze({ m: 'ort', c: [s[2], s[3]], name: s[0] }) };
      return;
    }
    box.hidden = true;
    stadt(st);
  }
  function hamburg(leer) {
    S.slug = null; layer.clearLayers();
    document.body.classList.toggle('fremd', !!leer);
    $('hhTeil').hidden = !!leer; $('stadtTeil').hidden = true; $('hmName').textContent = leer ? 'Deutschland' : 'Hamburg';
    document.title = leer ? 'Wo Deutschland Zeit verliert: Heatmap | Staucast' : 'Wo Hamburg Zeit verliert: Stau- und Bus-Heatmap | Staucast';
  }
  function stadt(st) {
    document.body.classList.add('fremd');
    $('hhTeil').hidden = true; $('stadtTeil').hidden = false; $('hmName').textContent = st.name;
    document.title = `Wo ${st.name} Zeit verliert: Bus-, Stau- und Unfall-Heatmap | Staucast`;
    if (S.slug === st.slug) return;
    S.slug = st.slug; S.name = st.name;
    $('stadtTeil').innerHTML = `<p class="sub">Busse, Bahnen, Rad-Unfälle, Staus und Baustellen in ${esc(st.name)}</p>
      <div class="seg" id="stView" style="margin:10px 0;display:grid;grid-template-columns:repeat(3,1fr);font-size:14px"><button data-v="bus">🚌 Bus, Bahn</button><button data-v="unf">🚲 Rad-Unfälle</button><button data-v="ab">🚧 Stau, Bau</button></div>
      <div id="stInhalt"><div class="find">Lade …</div></div>`;
    $('stView').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.view = b.dataset.v; male() };
    male();
  }
  async function hole(cache, url) {
    if (!(S.slug in cache)) cache[S.slug] = fetch(url, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
    return cache[S.slug];
  }
  async function male() {
    const slug = S.slug; if (!slug) return;
    $('stView').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S.view)));
    layer.clearLayers();
    if (S.view === 'bus') { const [d, v] = await Promise.all([hole(S.bus, HM + slug + '.json'), hole(S.verl, `data/verlauf/${slug}.json`)]); verlauf(d, v); if (slug === S.slug && S.view === 'bus') bus(d) }
    else if (S.view === 'ab') { const [d, sb] = await Promise.all([hole(S.ab, AB + slug + '.json'), stadtBau()]); if (slug === S.slug && S.view === 'ab') autobahn(d, sb?.staedte?.[slug]) }
    else { const d = await hole(S.unf, `data/unfall-staedte/${slug}.json`); if (slug === S.slug && S.view === 'unf') unf(d) }
  }

  // ---- Bus und Bahn
  function bus(d) {
    S._busDaten = d;
    const el = $('stInhalt'), ab = d?.abschnitte || [], wenig = !d || d.laeufe < 288 || ab.length < 50;  // 288 Läufe = 1 Tag
    if (!d || !ab.length) {
      el.innerHTML = `<div class="find">Für ${esc(S.name)} messen wir ${d ? 'seit ' + esc(datum(d.seit)) : 'ab jetzt'} alle 5 Minuten, wo Busse und Bahnen Zeit verlieren. Die Karte füllt sich in den nächsten Tagen, den Vergleich trocken, Regen und Schnee gibt es nach einigen Wochen.</div>`;
      return;
    }
    const top = ab.filter(x => x.m > 0).slice(0, 8), best = top[0];
    for (const x of ab.slice().reverse()) {
      if (x.m < 10) continue;
      L.polyline(x.g, { renderer: rend, color: heat(Math.min(1, x.m / 180)), weight: x.m >= 60 ? 5 : 3.5, opacity: .9 })
        .bindPopup(() => `<b>${esc(x.a)} → ${esc(x.b)}</b><br>${esc(x.art)} ${esc(x.l.join(', '))}<br>im Schnitt <b>${min(x.m)}</b> gegenüber dem Fahrplan, ${fmt(x.p * 100)} % der Fahrten verlieren hier eine Minute oder mehr<br><span style="opacity:.7">${fmt(x.n)} Fahrten gemessen</span>`).addTo(layer);
    }
    const wx = (d.wx || []).map((w, i) => ({ k: d.wx_namen[i], ...w })).filter(w => w.n >= 300);
    el.innerHTML = (best ? `<div class="find">Am meisten Zeit verlieren ${esc(({ Bus: 'Busse', 'U-Bahn': 'U-Bahnen', 'S-Bahn': 'S-Bahnen', 'Straßenbahn': 'Straßenbahnen', Regionalzug: 'Regionalzüge', 'Fähre': 'Fähren' })[best.art] || best.art)} in ${esc(S.name)} <b>von ${esc(best.a)} nach ${esc(best.b)}</b> (${best.l.length > 1 ? 'Linien' : 'Linie'} ${esc(best.l.join(', '))}): im Schnitt <b>${min(best.m)}</b> mehr als im Fahrplan, auf diesem einen Abschnitt.</div>` : '')
      + (wx.length ? `<p class="lab">Ab 3 Minuten zu spät, je nach Wetter</p><div class="wxz">${wx.map(w => `<div><b>${fmt(w.spaet * 100)} %</b>${WXN[w.k] || esc(w.k)}</div>`).join('')}</div>` : '')
      + `<div class="scale"><span>+10 s</span><i style="background:linear-gradient(90deg,${HEAT.join(',')})"></i><span>+3 min je Abschnitt</span></div>
      <p class="lab">Größter Zeitverlust (Halt zu Halt)</p>
      <ol class="top kurz" id="stTop">${top.map((x, i) => `<li data-i="${i}"><span>${esc(x.a)} → ${esc(x.b)}<br><span class="ln">${esc(x.art)} ${esc(x.l.join(', '))} · ${fmt(x.n)} Fahrten gemessen</span></span><span class="v">${min(x.m)}</span></li>`).join('')}</ol>
      <p class="warn">${wenig ? `<b>Noch wenige Messungen:</b> wir messen hier seit ${esc(datum(d.seit))}, die Werte werden mit jedem Tag genauer. ` : `Gemessen seit ${esc(datum(d.seit))}. `}Gezählt wird, wie viel Verspätung ein Bus oder eine Bahn zwischen zwei Halten dazugewinnt, alle 5 Minuten im Umkreis von rund 8 km um den Hauptbahnhof. Quelle: DELFI-Fahrplan und Echtzeit (CC BY 4.0), Wetter: DWD über Bright Sky.</p>`;
    $('stTop').onclick = e => { const li = e.target.closest('li[data-i]'); if (li) map.fitBounds(L.latLngBounds(top[+li.dataset.i].g), { maxZoom: 16, padding: [40, 40] }) };
  }

  // ---- Rad-Unfälle
  const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  function ortVon(la, lo) {
    const d = S._busDaten; if (!d) return `bei ${la.toFixed(4)}, ${lo.toFixed(4)}`;
    let best = null, bd = 1e9; const k = Math.cos(la * Math.PI / 180);
    for (const x of d.abschnitte) for (const [pt, nm] of [[x.g[0], x.a], [x.g[x.g.length - 1], x.b]]) { const q = ((pt[0] - la) * 111320) ** 2 + ((pt[1] - lo) * 111320 * k) ** 2; if (q < bd) { bd = q; best = nm } }
    return best && bd < 450 ** 2 ? 'bei ' + best : 'an dieser Stelle';
  }
  // Straßenname für einen Unfall-Schwerpunkt (eigener Server), sonst die nächste Haltestelle
  const strassen = new Map();
  async function strasse(la, lo) {
    const k = la.toFixed(4) + ',' + lo.toFixed(4);
    if (!strassen.has(k)) strassen.set(k, fetch(`https://motis.staucast.de/api/v1/reverse-geocode?place=${k}`).then(r => r.json()).then(d => {
      const x = (d || []).find(y => y.type === 'ADDRESS' && y.street) || (d || []).find(y => y.type === 'STOP');
      return x ? (x.street || x.name) : null }).catch(() => null));
    return strassen.get(k);
  }
  function unf(d) {
    const el = $('stInhalt'), U = d?.rows || [];
    if (!U.length) { el.innerHTML = '<div class="find">Für diese Stadt liegen keine Unfalldaten vor.</div>'; return }
    hole(S.bus, HM + S.slug + '.json').then(b => { S._busDaten = b });
    const ys = [...new Set(U.map(r => r[2]))].sort(), last = ys[ys.length - 1], rows = U.filter(r => r[2] === last), prev = U.filter(r => r[2] === last - 1).length;
    const z = map.getZoom(), m = z >= 16 ? 40 : z >= 15 ? 70 : z >= 14 ? 120 : z >= 13 ? 220 : z >= 12 ? 380 : 650, dl = m / 111320, dn = m / (111320 * Math.cos(rows[0][0] * Math.PI / 180));
    const cells = new Map();
    for (const r of rows) { const key = Math.floor(r[0] / dl) + '|' + Math.floor(r[1] / dn); let c = cells.get(key); if (!c) cells.set(key, c = { n: 0, la: 0, lo: 0, wet: 0, sev: 0, dead: 0 }); c.n++; c.la += r[0]; c.lo += r[1]; if (r[7] >= 1) c.wet++; if (r[6] <= 2) c.sev++; if (r[6] === 1) c.dead++ }
    const list = [...cells.values()].sort((a, b) => a.n - b.n), ref = Math.max(3, list[Math.floor(list.length * .98)]?.n || 1);
    for (const c of list) {
      const la = c.la / c.n, lo = c.lo / c.n;
      L.circleMarker([la, lo], { renderer: rend, radius: Math.max(2.5, Math.min(16, 2 + Math.sqrt(c.n) * 1.6)), weight: .6, color: 'rgba(0,0,0,.5)', fillColor: heat(Math.min(1, c.n / ref)), fillOpacity: .85 })
        .bindPopup(() => `<b>${c.n} Rad-Unfall${c.n > 1 ? 'e' : ''}</b> ${esc(ortVon(la, lo))}<br>davon ${c.wet} auf nasser oder glatter Straße<br>${c.sev - c.dead} schwer verletzt${c.dead ? ` · <b>${c.dead} verstorben</b>` : ''}`).addTo(layer);
    }
    for (const r of rows) if (r[6] === 1) L.circleMarker([r[0], r[1]], { renderer: rend, radius: 5, weight: 2, color: '#fff', fillColor: '#e4002b', fillOpacity: 1 })
      .bindPopup(`<b>Hier ist bei einem Rad-Unfall ein Mensch verstorben</b><br>${MON[(r[3] || 1) - 1]} ${r[2]}, gegen ${r[4]} Uhr`).addTo(layer);
    const n = rows.length, wet = rows.filter(r => r[7] >= 1).length, sev = rows.filter(r => r[6] <= 2).length, dead = rows.filter(r => r[6] === 1).length;
    const top = [...list].sort((a, b) => b.n - a.n).slice(0, 6);
    el.innerHTML = `<div class="find"><b>${fmt(n)} Rad-Unfälle mit Verletzten</b> gab es ${last} in ${esc(S.name)} und Umgebung${prev ? ` (${n >= prev ? '+' : '−'}${fmt(Math.abs(n / prev - 1) * 100)} % gegenüber ${last - 1})` : ''}. ${fmt(wet / n * 100)} % passierten auf nasser oder glatter Straße, bei ${fmt(sev)} wurde jemand schwer verletzt${dead ? `, <b>${dead} Menschen starben</b>` : ''}.</div>
      <div class="scale"><span>1 Unfall</span><i style="background:linear-gradient(90deg,${HEAT.join(',')})"></i><span>${ref}+ auf ${m} m</span></div>
      <p class="lab">Unfall-Schwerpunkte ${last}</p>
      <ol class="top kurz" id="stTop">${top.map((c, i) => `<li data-i="${i}"><span><span class="wo">${esc(ortVon(c.la / c.n, c.lo / c.n))}</span><br><span class="ln">davon ${c.sev - c.dead} schwer verletzt${c.dead ? `, ${c.dead} tödlich` : ''} · ${c.wet} bei Nässe</span></span><span class="v">${c.n} Unfälle</span></li>`).join('')}</ol>
      <p class="warn">Unfälle mit Verletzten, an denen ein Fahrrad beteiligt war (auch Pedelecs), im Umkreis von rund 12 km um den Hauptbahnhof. Quelle: Unfallatlas der Statistischen Ämter des Bundes und der Länder (dl-de/by-2-0).</p>`;
    $('stTop').onclick = e => { const li = e.target.closest('li[data-i]'); if (li) { const c = top[+li.dataset.i]; map.setView([c.la / c.n, c.lo / c.n], 16) } };
    const slug = S.slug;
    top.forEach(async (c, i) => { const s = await strasse(c.la / c.n, c.lo / c.n); const sp = $('stTop')?.querySelector(`li[data-i="${i}"] .wo`); if (s && sp && slug === S.slug) sp.textContent = s });
  }
  map.on('zoomend', () => { if (S.slug && S.view === 'unf') male() });
  // Fenster nicht unter dem Kasten links verstecken: Karte so weit schieben, dass es frei liegt
  map.on('popupopen', e => setTimeout(() => {
    const el = e.popup.getElement(), p = document.querySelector('.panel'); if (!el || !p || innerWidth < 700) return;
    const r = el.getBoundingClientRect(), q = p.getBoundingClientRect(), dx = r.left < q.right + 12 ? r.left - q.right - 16 : r.right > innerWidth - 12 ? r.right - innerWidth + 16 : 0, dy = r.top < 12 ? r.top - 16 : 0;
    if (dx || dy) map.panBy([dx, dy]);
  }, 300));

  // ---- Autobahn: Stau-Schwerpunkte (eigene Aufzeichnung) und Baustellen
  const dauer = m => m < 60 ? fmt(m) + ' min' : m < 600 ? fmt(m / 60, 1) + ' Std.' : fmt(m / 60) + ' Std.';
  const spitze = h => { const i = h.indexOf(Math.max(...h)); return Math.max(...h) ? `${i}–${i + 1} Uhr` : null };
  const BAU = { voll: ['#111', 6, '4 6'], lang: ['#c58b00', 5, '10 6'], kurz: ['#8b93a0', 4, '2 6'] };
  // Wetter: wie viel Prozent der Zeit mit diesem Wetter staut es (Abschnitt) bzw. Stau-Minuten je Stunde (ganzer Umkreis)
  const WX_MIN = 72;  // ab 6 Stunden mit diesem Wetter vergleichen
  let ABD = null;
  function wxAnteil(s) {
    const d = ABD, L = d?.wx_laeufe || [], N = d?.wx_namen || [];
    const t = N.map((k, i) => ({ k, p: L[i] >= WX_MIN ? (s.w?.[i] || 0) / L[i] : null })).filter(x => x.p != null);
    return t.length > 1 ? '<br>Stau-Anteil der Zeit: ' + t.map(x => `${WXN[x.k] || x.k} <b>${fmt(x.p * 100, x.p < .1 ? 1 : 0)} %</b>`).join(' · ') : '';
  }
  function wxUmkreis(d, sp) {
    const L = d.wx_laeufe || [], N = d.wx_namen || [], takt = d.takt || 5;
    return N.map((k, i) => ({ k, n: L[i], m: L[i] ? sp.reduce((a, s) => a + (s.w?.[i] || 0), 0) * takt / (L[i] * takt / 60) : 0 }));
  }
  function autobahn(d, sb) {
    const el = $('stInhalt'); ABD = d;
    // Baustellen in der Stadt (offene Daten der Stadt), unter den Autobahn-Linien
    let sbHtml = '';
    if (sb) {
      for (const x of sb.baustellen) {
        const c = x.voll ? '#e4002b' : '#f39200', pop = () => `<b>🚧 ${esc(x.titel)}</b>${x.ort ? `<br>${esc(x.ort)}` : ''}${x.voll ? '<br><b>Vollsperrung</b>' : ''}${x.was && x.was !== x.titel ? `<br><span style="font-size:13px">${esc(x.was)}</span>` : ''}<br>${x.bis ? 'bis ' + new Date(x.bis).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : x.bis_text ? 'bis ' + esc(x.bis_text) : ''}<br><span style="opacity:.7">${esc(sb.quelle)}</span>`;
        if (x.l) for (const l of x.l) L.polyline(l, { renderer: rend, color: c, weight: 4, opacity: .85, dashArray: x.voll ? null : '5 4' }).bindPopup(pop).addTo(layer);
        else L.circleMarker(x.p, { renderer: rend, radius: 4.5, color: '#fff', weight: 1, fillColor: c, fillOpacity: .9 }).bindPopup(pop).addTo(layer);
      }
      const v = sb.baustellen.filter(x => x.voll).length;
      sbHtml = `<p class="lab">🏙️ ${fmt(sb.baustellen.length)} Baustellen in der Stadt${v ? `, ${v} mit Vollsperrung` : ''}</p><p style="font-size:13px;margin:2px 0 8px"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#e4002b;vertical-align:-1px"></span> Vollsperrung &nbsp; <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#f39200;vertical-align:-1px"></span> Baustelle, Einschränkung &nbsp; <span style="opacity:.7">Quelle: ${esc(sb.quelle)}, heute gültig</span></p>`;
    }
    if (!d) { el.innerHTML = `<div class="find">Für ${esc(S.name)} zeichnen wir die Autobahn-Staus ab jetzt alle 5 Minuten auf. Schau in ein paar Stunden wieder rein.</div>`; return }
    const sp = d.schwerpunkte || [], bs = d.baustellen || [], takt = d.takt || 5, max = Math.max(1, ...sp.map(s => s.n));
    const tage = Math.max(1, Math.round(d.laeufe * takt / 1440)), wenig = d.laeufe < 288 * 3;
    for (const b of bs) {
      const [c, w, da] = BAU[b.voll ? 'voll' : b.kurz ? 'kurz' : 'lang'];
      L.polyline(b.g, { renderer: rend, color: '#fff', weight: w + 3, opacity: .35, interactive: false }).addTo(layer);
      L.polyline(b.g, { renderer: rend, color: c, weight: w, dashArray: da, opacity: .95 })
        .bindPopup(`<b>🚧 ${esc(b.road)} ${esc(b.titel)}</b><br>${esc(b.richtung)}<br>${b.voll ? '<b>Vollsperrung</b>' : b.kurz ? 'Tagesbaustelle' : 'Baustelle'}${b.km ? ` auf ${fmt(b.km, 1)} km` : ''}${b.tempo ? `, max. ${b.tempo} km/h` : ''}${b.bis ? `<br>bis ${esc(new Date(b.bis).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }))}` : ''}<br><span style="opacity:.7">Autobahn GmbH des Bundes</span>`).addTo(layer);
    }
    for (const s of sp.slice().reverse()) {
      L.polyline(s.g, { renderer: rend, color: '#fff', weight: 10, opacity: .35, interactive: false }).addTo(layer);
      L.polyline(s.g, { renderer: rend, color: heat(s.n / max * .999), weight: 7, opacity: .95 })
        .bindPopup(() => `<b>${esc(s.road)} ${esc(s.titel)}</b><br>${esc(s.richtung)}<br>Stau oder stockend: <b>${dauer(s.n * takt)}</b> seit ${esc(datum(d.seit))}${s.stau ? `, davon ${dauer(s.stau * takt)} Stau` : ''}${spitze(s.h) ? `<br>am häufigsten ${spitze(s.h)}` : ''}${s.v ? `<br>im Schnitt <b>+${fmt(s.v)} min</b> Reisezeitverlust` : ''}${wxAnteil(s)}`).addTo(layer);
    }
    const top = sp.slice(0, 6), b0 = top[0], voll = bs.filter(b => b.voll).length;
    const wu = wxUmkreis(d, sp), gut = wu.filter(w => w.n >= WX_MIN), tr = gut.find(w => w.k === 'trocken'), sch = gut.filter(w => w.k !== 'trocken' && w.k !== 'hitze').sort((a, b) => b.m - a.m)[0];
    const fak = tr && sch && tr.m > 0 ? sch.m / tr.m : null;
    const wxHtml = gut.length > 1
      ? (fak && fak >= 1.15 ? `<div class="find" style="border-color:#4ea3ff">Bei ${sch.k === 'schnee' ? 'Schnee und Glätte' : 'Regen'} staut es rund um ${esc(S.name)} <b>${fmt(fak, 1)}-mal so viel</b> wie bei trockenem Wetter.</div>` : '')
        + `<p class="lab">Stau-Minuten je Stunde im Umkreis, je nach Wetter</p><div class="wxz">${gut.map(w => `<div><b>${fmt(w.m)} min</b>${WXN[w.k] || esc(w.k)}</div>`).join('')}</div>`
      : `<p class="lab">Wetter</p><p style="font-size:13px;margin:2px 0 8px">Jeder Lauf merkt sich das Wetter in ${esc(S.name)}${d.wx_jetzt ? ` (gerade ${WXN[d.wx_jetzt] || esc(d.wx_jetzt)})` : ''}. Den Vergleich, wie viel mehr es bei Regen oder Schnee staut, zeigen wir, sobald für jedes Wetter mindestens 6 Stunden aufgezeichnet sind.</p>`;
    el.innerHTML = (b0 ? `<div class="find">Am häufigsten staut es rund um ${esc(S.name)} auf der <b>${esc(b0.road)} zwischen ${esc(b0.titel.replace(' - ', ' und '))}</b> (${esc(b0.richtung)}): ${dauer(b0.n * takt)} Stau oder stockender Verkehr ${wenig ? 'seit ' + esc(datum(d.seit)) : `in ${tage} Tagen`}${spitze(b0.h) ? `, am häufigsten ${spitze(b0.h)}` : ''}.</div>`
      : `<div class="find">Seit ${esc(datum(d.seit))} gab es auf den Autobahnen im Umkreis von ${d.umkreis} km um ${esc(S.name)} keinen Stau. Wir zeichnen weiter alle 5 Minuten auf.</div>`)
      + wxHtml + sbHtml + `<div class="scale"><span>selten</span><i style="background:linear-gradient(90deg,${HEAT.join(',')})"></i><span>${dauer(max * takt)} Stau</span></div>
      <p class="lab">🛣️ ${fmt(d.baustellen_n || bs.length)} Autobahn-Baustellen im Umkreis${voll ? `, ${voll} mit Vollsperrung` : ''}</p>
      <p style="font-size:13px;margin:2px 0 8px;line-height:1.7"><span style="display:inline-block;width:22px;border-top:4px dashed #c58b00;vertical-align:middle"></span> Baustelle &nbsp; <span style="display:inline-block;width:22px;border-top:4px dotted #8b93a0;vertical-align:middle"></span> Tagesbaustelle &nbsp; <span style="display:inline-block;width:22px;border-top:4px dashed #ddd;vertical-align:middle"></span> Vollsperrung</p>`
      + (top.length ? `<p class="lab">Häufigste Staus</p><ol class="top kurz" id="stTop">${top.map((s, i) => `<li data-i="${i}"><span>${esc(s.road)} ${esc(s.titel)}<br><span class="ln">${esc(s.richtung)}${s.v ? ` · im Schnitt +${fmt(s.v)} min` : ''}${spitze(s.h) ? ` · meist ${spitze(s.h)}` : ''}</span></span><span class="v">${dauer(s.n * takt)}</span></li>`).join('')}</ol>` : '')
      + `<p class="warn">${wenig ? `<b>Noch wenige Messungen:</b> wir zeichnen seit ${esc(datum(d.seit))} auf, die Schwerpunkte werden mit jedem Tag genauer. ` : `Aufgezeichnet seit ${esc(datum(d.seit))}. `}Alle 5 Minuten speichert Staucast, auf welchen Autobahn-Abschnitten im Umkreis von ${d.umkreis} km Stau oder stockender Verkehr gemeldet ist, und das Wetter in der Stadt dazu. Baustellen: aktueller Stand. Quelle: Autobahn GmbH des Bundes (verkehr.autobahn.de), Wetter: DWD über Bright Sky.</p>`;
    $('stTop') && ($('stTop').onclick = e => { const li = e.target.closest('li[data-i]'); if (li) map.fitBounds(L.latLngBounds(top[+li.dataset.i].g), { maxZoom: 14, padding: [40, 40] }) });
    // Stadt mittig im freien Teil der Karte (rechts vom Kasten), Umkreis grob sichtbar
    const st = (window.StaucastStadtwahl?.STAEDTE || []).find(s => s[1] === S.slug);
    if (st) { map.setView([st[2], st[3]], 10, { animate: false }); if (innerWidth > 700) map.panBy([-220, 0], { animate: false }) }
  }

  // ---- Stadtwahl: Karte zum Ort, beim Verschieben übernimmt die Heatmap den neuen Ort
  const hin = a => { if (!a) return; if (a.m === 'hh') map.setView([53.56, 10.0], 12); else if (a.m === 'de') map.fitBounds([[47.3, 5.9], [55.0, 15.0]]); else if (a.c) map.setView(a.c, 12) };
  addEventListener('staucast:gebiet', e => { e.preventDefault(); hin(e.detail); zeige(e.detail) });
  const a0 = lies(); if (a0 && a0.m !== 'hh' && a0.m !== 'ich') hin(a0);
  addEventListener('DOMContentLoaded', () => { zeige(lies()); window.StaucastStadtwahl && StaucastStadtwahl.folge(map, zeige) });
})();

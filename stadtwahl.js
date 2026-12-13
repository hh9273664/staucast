// Stadtwahl oben auf jeder Seite: "📍 Hamburg ▾" öffnet eine Liste mit Standort, Suche, großen Städten und ganz Deutschland.
// Die Wahl steht nur im Browser (localStorage "staucast.gebiet", dieselbe wie im Kasten "jetzt" der Live-Karte).
// Seiten können reagieren: window.addEventListener('staucast:gebiet', e => …) mit e.detail = { m, c, name, r }.
//   m: 'hh' Hamburg · 'ort' Stadt oder Ort (c = [lat, lon], name) · 'ich' eigener Standort · 'de' ganz Deutschland
// Ohne eigene Reaktion springen Stadtseiten zur Seite der gewählten Stadt.
(() => {
  const KEY = 'staucast.gebiet', HINWEIS = 'staucast.hinweis-ort', TR = 'https://motis.staucast.de/api/v1';
  // Name, Adresse der Stadtseite, Lage des Hauptbahnhofs (aus stadt-bahnhoefe.json)
  const STAEDTE = [["Augsburg","augsburg",48.3654,10.8856],["Berlin","berlin",52.5256,13.3695],["Bremen","bremen",53.0835,8.8138],["Cottbus","cottbus",51.7505,14.3275],["Dortmund","dortmund",51.5179,7.4593],["Dresden","dresden",51.0399,13.7329],["Düsseldorf","duesseldorf",51.22,6.7943],["Erfurt","erfurt",50.9724,11.038],["Flensburg","flensburg",54.774,9.4365],["Frankfurt","frankfurt",50.1067,8.6628],["Freiburg","freiburg",47.9968,7.8414],["Fulda","fulda",50.5549,9.6842],["Greifswald","greifswald",54.0929,13.3703],["Göttingen","goettingen",51.5368,9.9261],["Halle (Saale)","halle-saale",51.4775,11.9871],["Hamburg","hamburg",53.5527,10.0069],["Hannover","hannover",52.3765,9.7411],["Hof","hof",50.3084,11.9247],["Kassel","kassel",51.3183,9.4895],["Kempten","kempten",47.7121,10.3165],["Kiel","kiel",54.315,10.132],["Koblenz","koblenz",50.3509,7.5883],["Köln","koeln",50.943,6.9587],["Leipzig","leipzig",51.3455,12.3821],["Magdeburg","magdeburg",52.1305,11.627],["Mannheim","mannheim",49.4794,8.4689],["München","muenchen",48.1402,11.5583],["Münster","muenster",51.9566,7.6357],["Nürnberg","nuernberg",49.4456,11.083],["Oldenburg","oldenburg",53.1443,8.2227],["Osnabrück","osnabrueck",52.2729,8.0618],["Passau","passau",48.5736,13.4508],["Regensburg","regensburg",49.0117,12.0996],["Rostock","rostock",54.0782,12.1311],["Saarbrücken","saarbruecken",49.2411,6.991],["Schwerin","schwerin",53.6347,11.4075],["Stuttgart","stuttgart",48.7848,9.1828],["Trier","trier",49.7568,6.6525],["Ulm","ulm",48.3994,9.9826],["Würzburg","wuerzburg",49.8018,9.9358]];
  const root = location.pathname.startsWith('/stadt/') ? '/' : '';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lies = () => { try { const a = JSON.parse(localStorage.getItem(KEY)); if (a && ['hh', 'ich', 'ort', 'de'].includes(a.m)) return a } catch (e) {} return null };
  const name = a => !a || a.m === 'hh' ? 'Hamburg' : a.m === 'de' ? 'Deutschland' : a.m === 'ich' ? 'Mein Standort' : a.name;
  const dist = (a, b) => Math.hypot((a[0] - b[0]) * 111, (a[1] - b[1]) * 111 * Math.cos(a[0] * Math.PI / 180));
  const naechste = c => STAEDTE.map(s => ({ s, d: dist(c, [s[2], s[3]]) })).sort((x, y) => x.d - y.d)[0];

  function setze(a) {
    const alt = lies(), r = alt?.r || 10;
    const neu = a.m === 'ort' ? { m: 'ort', c: a.c, name: a.name, r: a.r || r } : { m: a.m, r };
    try { localStorage.setItem(KEY, JSON.stringify(neu)); localStorage.setItem(HINWEIS, '1') } catch (e) {}
    beschrifte(neu);
    const ev = new CustomEvent('staucast:gebiet', { detail: neu, cancelable: true });
    // Stadtseiten (und Seiten ohne eigene Reaktion): zur passenden Stadtseite springen
    if (window.dispatchEvent(ev) && root) {
      if (neu.m === 'de') location.href = '/stadt/';
      else if (neu.m === 'hh') location.href = '/stadt/hamburg/';
      else if (neu.c) { const n = naechste(neu.c); if (n && n.d < 40) location.href = `/stadt/${n.s[1]}/` }
    }
  }

  // ---- Knopf und Liste
  const css = document.createElement('style');
  css.textContent = `.stw{position:relative;display:inline-block;margin:0 0 10px}
    .stw-b{display:inline-flex;align-items:center;gap:6px;font:700 14px Archivo,system-ui;padding:7px 12px;border-radius:999px;border:1px solid light-dark(#d9dde2,#2f3742);background:light-dark(#f3f4f6,#1a1f27);color:inherit;cursor:pointer}
    .stw-b:hover{border-color:#9b1520}.stw-b .pf{font-size:11px;opacity:.7}
    .stw-l{position:fixed;z-index:2500;top:50%;left:50%;transform:translate(-50%,-50%);width:min(560px,calc(100vw - 24px));max-height:min(82vh,640px);overflow:auto;box-shadow:0 0 0 100vmax rgba(0,0,0,.55),0 12px 32px rgba(0,0,0,.4)!important;background:light-dark(#fff,#151a21);color:light-dark(#111,#e9edf2);
      border:1px solid light-dark(#d9dde2,#2f3742);border-radius:16px;padding:18px 20px 20px;font:15px/1.45 Archivo,system-ui,sans-serif}
    .stw-kopf{display:flex;align-items:center;justify-content:space-between;font-size:18px;margin:0 0 12px}.stw-x{border:0;background:none;color:inherit;font-size:20px;cursor:pointer;padding:2px 6px}
    .stw-zwei{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 10px}.stw-zwei .gross{margin:0!important;text-align:center!important}
    .stw-l h3{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:light-dark(#5b6470,#98a2ae);margin:12px 0 6px}
    .stw-l .gross{display:block;width:100%;text-align:left;font:700 14px Archivo,system-ui;padding:9px 10px;border-radius:9px;border:1px solid light-dark(#d9dde2,#2f3742);background:transparent;color:inherit;cursor:pointer;margin-bottom:6px}
    .stw-l form{display:flex;gap:6px}.stw-l input{flex:1;font:inherit;padding:8px 10px;border-radius:8px;border:1px solid light-dark(#d9dde2,#2f3742);background:transparent;color:inherit}
    .stw-l form button{font:700 13px Archivo,system-ui;padding:8px 10px;border-radius:8px;border:0;background:#9b1520;color:#fff;cursor:pointer}
    .stw-hits button{display:block;width:100%;text-align:left;padding:7px 8px;border:0;border-radius:7px;background:transparent;color:inherit;font:inherit;cursor:pointer}.stw-hits button:hover{background:light-dark(#f3f4f6,#222832)}
    .stw-hits small{color:light-dark(#5b6470,#98a2ae)}
    .stw-st{display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:7px}.stw-st button{font:600 14px Archivo,system-ui;padding:8px 10px;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-radius:999px;border:1px solid light-dark(#d9dde2,#2f3742);background:transparent;color:inherit;cursor:pointer}
    .stw-l button[aria-current=true]{background:#9b1520;border-color:#9b1520;color:#fff}
    .stw-l button:focus-visible,.stw-b:focus-visible{outline:3px solid #9b1520;outline-offset:2px}
    .stw-tipp{display:flex;align-items:center;gap:8px;margin:-4px 0 10px;font-size:13px;color:light-dark(#5b6470,#98a2ae)}
    .stw-tipp a{color:inherit;font-weight:700}.stw-tipp button{border:0;background:none;color:inherit;cursor:pointer;font-size:15px;padding:0 4px}`;
  document.head.appendChild(css);

  function baue(ort) {
    const box = document.createElement('div'); box.className = 'stw';
    box.innerHTML = `<button type="button" class="stw-b" aria-haspopup="true" aria-expanded="false" title="Stadt oder Ort wählen"><span aria-hidden="true">📍</span><span class="stw-n"></span><span class="pf" aria-hidden="true">▾</span></button>`;
    ort(box);
    const knopf = box.querySelector('.stw-b');
    knopf.onclick = e => { e.stopPropagation(); box._l ? schliesse(box) : oeffne(box) };
    return box;
  }
  function schliesse(box) { box._l?.remove(); box._l = null; box.querySelector('.stw-b')?.setAttribute('aria-expanded', 'false') }
  function oeffne(box) {
    const a = lies() || { m: 'hh' };
    const l = document.createElement('div'); l.className = 'stw-l'; l.setAttribute('role', 'dialog'); l.setAttribute('aria-label', 'Stadt wählen');
    const akt = s => (s[0] === 'Hamburg' ? a.m === 'hh' : a.m === 'ort' && a.name === s[0]);
    l.innerHTML = `<div class="stw-kopf"><b>Ort wählen</b><button type="button" class="stw-x" data-a="zu" aria-label="Schließen">✕</button></div>
      <div class="stw-zwei"><button type="button" class="gross" data-a="ich"${a.m === 'ich' ? ' aria-current="true"' : ''}>📍 Mein Standort</button><button type="button" class="gross" data-a="de"${a.m === 'de' ? ' aria-current="true"' : ''}>🇩🇪 Ganz Deutschland</button></div>
      <form><input type="search" placeholder="Ort oder Adresse suchen" aria-label="Ort oder Adresse suchen"><button type="submit">Suchen</button></form><div class="stw-hits"></div>
      <h3>Große Städte</h3><div class="stw-st">${STAEDTE.map((s, i) => `<button type="button" data-i="${i}"${akt(s) ? ' aria-current="true"' : ''}>${esc(s[0])}</button>`).join('')}</div>`;
    document.body.appendChild(l); box._l = l; box.querySelector('.stw-b').setAttribute('aria-expanded', 'true');
    const fertig = x => { schliesse(box); setze(x) };
    l.onclick = e => {
      e.stopPropagation();
      const b = e.target.closest('button'); if (!b || b.type === 'submit') return;
      if (b.dataset.a === 'zu') return schliesse(box);
      if (b.dataset.a === 'de') return fertig({ m: 'de' });
      if (b.dataset.a === 'ich') {
        if (!navigator.geolocation) { b.textContent = 'Standort wird von diesem Browser nicht unterstützt'; return }
        b.textContent = '📍 Standort wird abgefragt …';
        // Der Standort bleibt im Browser; gespeichert wird nur die Wahl "Mein Standort"
        navigator.geolocation.getCurrentPosition(p => {
          const c = [p.coords.latitude, p.coords.longitude];
          if (root) { const n = naechste(c); return fertig(n && n.d < 40 ? { m: 'ort', c: [n.s[2], n.s[3]], name: n.s[0] } : { m: 'de' }) }
          fertig({ m: 'ich', c });
        }, () => { b.textContent = '📍 Standort nicht verfügbar – bitte Stadt wählen' }, { enableHighAccuracy: false, maximumAge: 120e3, timeout: 15000 });
        return;
      }
      if (b.dataset.i != null) { const s = STAEDTE[+b.dataset.i]; return fertig(s[0] === 'Hamburg' ? { m: 'hh' } : { m: 'ort', c: [s[2], s[3]], name: s[0] }) }
      if (b.dataset.h != null) { const x = l._hits[+b.dataset.h]; return fertig({ m: 'ort', c: [x.lat, x.lon], name: x.name }) }
    };
    l.querySelector('form').onsubmit = async e => {
      e.preventDefault(); const q = l.querySelector('input').value.trim(), h = l.querySelector('.stw-hits'); if (q.length < 2) return;
      h.textContent = 'sucht …';
      try {
        const d = await (await fetch(`${TR}/geocode?text=${encodeURIComponent(q)}&language=de`)).json();
        l._hits = (d || []).filter(x => x.lat > 47.2 && x.lat < 55.1 && x.lon > 5.8 && x.lon < 15.1).slice(0, 6);
        h.innerHTML = l._hits.length ? l._hits.map((x, i) => `<button type="button" data-h="${i}">${esc(x.name)}${x.areas?.length ? ` <small>${esc((x.areas.find(a => a.default) || x.areas[x.areas.length - 1] || {}).name || '')}</small>` : ''}</button>`).join('') : 'Nichts gefunden.';
      } catch (err) { h.textContent = 'Suche gerade nicht möglich.' }
    };
    setTimeout(() => l.querySelector('input').focus({ preventScroll: true }), 0);
  }
  document.addEventListener('click', e => { for (const b of document.querySelectorAll('.stw')) if (!b.contains(e.target) && !b._l?.contains(e.target)) schliesse(b) });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') for (const b of document.querySelectorAll('.stw')) schliesse(b) });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.stw').forEach(schliesse) });

  function beschrifte(a) {
    for (const n of document.querySelectorAll('.stw-n')) n.textContent = name(a);
    document.querySelectorAll('.stw-tipp').forEach(t => { if (a) t.remove() });
  }

  // ---- einsetzen: unter der Überschrift (Kartenseiten) bzw. unter der Navigation (Stadtseiten)
  function los() {
    const ziel = document.querySelector('[data-stadtwahl]') || document.querySelector('.panel h1, main h1');
    if (!ziel) return;
    const box = baue(b => ziel.hasAttribute('data-stadtwahl') ? ziel.appendChild(b) : ziel.insertAdjacentElement('beforebegin', b));
    let a = lies();
    // Stadtseite: zeigt immer ihre eigene Stadt an
    if (root && window.STADT) a = window.STADT.name === 'Hamburg' ? { m: 'hh' } : { m: 'ort', name: window.STADT.name, c: [window.STADT.lat, window.STADT.lon] };
    beschrifte(a || { m: 'hh' });
    // einmaliger Tipp auf der Live-Karte, solange nichts gewählt ist
    let gesehen = false; try { gesehen = !!localStorage.getItem(HINWEIS) } catch (e) {}
    if (!lies() && !gesehen && document.body.dataset.seite === 'live') {
      const t = document.createElement('div'); t.className = 'stw-tipp';
      t.innerHTML = '<span>Nicht in Hamburg? <a href="#">Stadt wählen</a></span><button type="button" aria-label="Hinweis schließen">×</button>';
      box.insertAdjacentElement('afterend', t);
      t.querySelector('a').onclick = e => { e.preventDefault(); e.stopPropagation(); oeffne(box) };
      t.querySelector('button').onclick = () => { try { localStorage.setItem(HINWEIS, '1') } catch (e) {} t.remove() };
    }
  }
  // Der Kasten "jetzt" kann das Gebiet auch selbst ändern: Beschriftung mitziehen
  window.addEventListener('staucast:gebiet-intern', e => beschrifte(e.detail));
  // Karten auf Route, Bahn und Heatmap: Verschiebt man sie an einen anderen Ort, gilt dieser Ort sofort als Wahl
  // (ohne die Karte zurückzuspringen). Herausgezoomt wird es ganz Deutschland. cb(neu) bekommt die neue Wahl.
  const inHH = c => c[0] > 53.39 && c[0] < 53.74 && c[1] > 9.73 && c[1] < 10.33;
  async function ortsname(c) {
    try {
      const d = await (await fetch(`${TR}/reverse-geocode?place=${c[0].toFixed(3)},${c[1].toFixed(3)}`)).json();
      const ar = d?.[0]?.areas || [], x = ar.find(y => y.default) || ar.filter(y => y.adminLevel >= 6 && y.adminLevel <= 8).pop();
      return x ? x.name : null;
    } catch (e) { return null }
  }
  function folge(map, cb) {
    // nur Bewegungen, die du selbst machst (Ziehen, Zoomen, Tasten), nicht das Einpassen einer Route
    let nr = 0, selbst = 0; const el = map.getContainer();
    ['pointerdown', 'mousedown', 'wheel', 'touchstart', 'keydown'].forEach(ev => el.addEventListener(ev, () => selbst = Date.now(), { passive: true, capture: true }));
    map.on('dragstart zoomstart', () => { if (selbst && Date.now() - selbst < 1500) selbst = Date.now() });
    map.on('dragstart', () => selbst = Date.now());
    map.on('moveend', async () => {
      if (Date.now() - selbst > 4000) return;
      const a = lies() || { m: 'hh', r: 10 }, m = map.getCenter(), c = [m.lat, m.lng], z = map.getZoom(), id = ++nr;
      let neu = null;
      if (z <= 7) { if (a.m !== 'de') neu = { m: 'de', r: a.r } }
      else if (z < 10) return;
      else if (inHH(c)) { if (a.m !== 'hh') neu = { m: 'hh', r: a.r } }
      else if (a.m === 'hh' || a.m === 'de' || !a.c || dist(a.c, c) >= 1.5) {
        const n = await ortsname(c); if (id !== nr || !n) return;
        neu = { m: 'ort', c: [+c[0].toFixed(4), +c[1].toFixed(4)], name: n, r: a.r || 10 };
      }
      if (!neu) return;
      try { localStorage.setItem(KEY, JSON.stringify(neu)) } catch (e) {}
      beschrifte(neu); cb && cb(neu);
    });
  }
  window.StaucastStadtwahl = { lies, setze, name, STAEDTE, folge };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', los) : los();
})();

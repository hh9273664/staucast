// Datenschutz-Hinweis und Besuchszähler.
// Gezählt wird nur mit Einwilligung: Erst nach "Alle akzeptieren" oder gesetztem Häkchen bei Statistik meldet die Seite ihren Aufruf an den eigenen
// Zähler (zaehler.staucast.de) und zeigt die Besuche unten im Bogen. Ohne Einwilligung geht keine Anfrage an den Zähler.
// Die Wahl steht nur in diesem Browser (localStorage "staucast.einwilligung") und lässt sich jederzeit ändern:
// unten "Datenschutz-Einstellungen" oder in der Datenschutzerklärung.
(() => {
  const API = 'https://zaehler.staucast.de/hit.php', KEY = 'staucast.einwilligung', VERSION = 1;
  const live = /(^|\.)staucast\.de$/.test(location.hostname);
  const test = new URLSearchParams(location.search).has('zaehler');
  const root = location.pathname.startsWith('/stadt/') ? '/' : '';

  const lies = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && v.v === VERSION ? v : null } catch (e) { return null } };
  const speichere = ja => { try { localStorage.setItem(KEY, JSON.stringify({ v: VERSION, zaehlen: ja, am: new Date().toISOString().slice(0, 10) })) } catch (e) {} };

  let gezaehlt = false;
  function zaehlen() {
    if (gezaehlt || (!live && !test)) return; gezaehlt = true;
    const teile = location.pathname.split('/').filter(Boolean);
    const f = (teile[0] === 'stadt' ? 'stadt' : (teile.pop() || '')).replace('.html', '');
    const page = { '': 'live', index: 'live' }[f] ?? f;
    let ref = '';
    try { const h = new URL(document.referrer).hostname; if (h && !/(^|\.)staucast\.(de|com)$/.test(h)) ref = h; } catch (e) {}
    const q = live ? `?p=${encodeURIComponent(page)}&r=${encodeURIComponent(ref)}` : '?nur=1';
    fetch(API + q, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then(r => r.ok ? r.json() : null).then(d => {
      if (!d || d.besuche == null) return;
      const el = document.querySelector('.legal'); if (!el || el.querySelector('.besuche')) return;
      const s = document.createElement('span');
      s.className = 'besuche';
      s.title = d.seit ? 'Besuche seit ' + new Date(d.seit).toLocaleDateString('de-DE') + ', ein Besucher zählt einmal pro Tag' : '';
      s.textContent = ' · ' + d.besuche.toLocaleString('de-DE') + (d.besuche === 1 ? ' Besuch' : ' Besuche');
      el.appendChild(s);
    }).catch(() => {});
  }

  // ---- Hinweis unten (wie bei Borlabs): Kategorien mit Häkchen, "Alle akzeptieren", "Auswahl speichern", "Nur Essenzielle".
  // Das Häkchen bei Statistik ist am Anfang NICHT gesetzt: eine vorausgefüllte Einwilligung wäre unwirksam (EuGH, Planet49).
  function zeige() {
    if (document.getElementById('sc-ds')) return;
    if (!document.getElementById('sc-ds-css')) {
      const st = document.createElement('style'); st.id = 'sc-ds-css';
      st.textContent = `#sc-ds{position:fixed;z-index:3000;left:50%;bottom:14px;transform:translateX(-50%);width:min(560px,calc(100% - 20px));max-height:calc(100% - 28px);overflow:auto;
        background:light-dark(#fff,#151a21);color:light-dark(#111,#e9edf2);border:2px solid #9b1520;border-radius:14px;
        box-shadow:0 12px 36px rgba(0,0,0,.4);padding:16px 18px;font:14px/1.45 Archivo,system-ui,sans-serif}
        #sc-ds h2{font-size:17px;margin:0 0 6px}#sc-ds p{margin:0 0 8px}#sc-ds a{color:inherit}
        #sc-ds .kat{display:flex;flex-direction:column;gap:8px;margin:10px 0}
        #sc-ds label{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;align-items:start;padding:10px 12px;border:1px solid light-dark(#d9dde2,#2f3742);border-radius:10px;cursor:pointer}
        #sc-ds label.fest{cursor:default;opacity:.85}
        #sc-ds input{width:20px;height:20px;margin:1px 0 0;accent-color:#9b1520}
        #sc-ds label b{font-size:14px}#sc-ds label small{grid-column:2;color:light-dark(#5b6470,#98a2ae);font-size:12.5px}
        #sc-ds .k{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
        #sc-ds button{flex:1 1 180px;font:700 14px Archivo,system-ui;padding:11px;border-radius:9px;cursor:pointer;border:1px solid light-dark(#c9ced5,#3a424d);background:light-dark(#f3f4f6,#222832);color:inherit}
        #sc-ds button.alle{background:#9b1520;border-color:#9b1520;color:#fff}
        #sc-ds .nur{display:block;margin:10px auto 0;background:none;border:0;padding:4px;font:600 13px Archivo,system-ui;text-decoration:underline;cursor:pointer;color:inherit;flex:none}
        #sc-ds button:focus-visible,#sc-ds input:focus-visible{outline:3px solid #9b1520;outline-offset:2px}
        @media(max-width:520px){#sc-ds{bottom:0;width:100%;border-radius:14px 14px 0 0}}`;
      document.head.appendChild(st);
    }
    const w = lies();
    const d = document.createElement('section');
    d.id = 'sc-ds'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-labelledby', 'sc-ds-t');
    d.innerHTML = `<h2 id="sc-ds-t">Datenschutz-Einstellungen</h2>
      <p>Staucast setzt <b>keine Cookies</b>, nutzt <b>kein Tracking</b> und keine Werbung. Wähle, was du erlauben möchtest:</p>
      <div class="kat">
        <label class="fest"><input type="checkbox" checked disabled><b>Essenziell</b>
          <small>Nötig, damit Karten, Routen und Abfahrten laufen, und um deine Einstellungen in diesem Browser zu merken. Immer aktiv.</small></label>
        <label><input type="checkbox" id="sc-ds-stat"${w && w.zaehlen ? ' checked' : ''}><b>Statistik: anonyme Besuchszählung</b>
          <small>Unser eigener Zähler bildet aus IP-Adresse und Browser einen Prüfwert, der am nächsten Tag gelöscht wird. Gespeichert werden nur Summen pro Tag, keine Cookies.</small></label>
      </div>
      <p>Deinen <b>Standort</b> nutzen wir nur, wenn du ihn selbst antippst; dein Browser fragt dann noch einmal nach. <a href="${root}datenschutz.html">Datenschutzerklärung</a> · <a href="${root}impressum.html">Impressum</a></p>
      <div class="k"><button type="button" class="wahl">Auswahl speichern</button><button type="button" class="alle">Alle akzeptieren</button></div>
      <button type="button" class="nur">Nur Essenzielle akzeptieren</button>`;
    document.body.appendChild(d);
    const fertig = ja => { speichere(ja); d.remove(); if (ja) zaehlen(); else entferneZahl(); melde() };
    d.querySelector('.alle').onclick = () => fertig(true);
    d.querySelector('.wahl').onclick = () => fertig(d.querySelector('#sc-ds-stat').checked);
    d.querySelector('.nur').onclick = () => fertig(false);
    d.querySelector('.alle').focus({ preventScroll: true });
  }
  const entferneZahl = () => document.querySelectorAll('.besuche').forEach(x => x.remove());
  const melde = () => window.dispatchEvent(new CustomEvent('staucast:einwilligung', { detail: lies() }));

  // Link "Datenschutz-Einstellungen" neben Impressum und Datenschutz
  function link() {
    for (const el of document.querySelectorAll('.legal, footer .mute, main > p.mute:last-of-type')) {
      if (el.querySelector('.sc-ds-l') || !/Datenschutz/.test(el.textContent)) continue;
      const a = document.createElement('a'); a.href = '#'; a.className = 'sc-ds-l'; a.textContent = 'Datenschutz-Einstellungen';
      a.onclick = e => { e.preventDefault(); zeige() };
      el.append(' · ', a);
    }
  }

  window.StaucastDatenschutz = { zeige, wahl: lies, setze: ja => { speichere(ja); document.getElementById('sc-ds')?.remove(); if (ja) zaehlen(); else entferneZahl(); melde() } };
  const los = () => { link(); const w = lies(); if (!w) zeige(); else if (w.zaehlen) zaehlen() };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', los) : los();
})();

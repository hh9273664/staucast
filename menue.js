// Menü „☰ Mehr“ in der oberen Leiste (.pnav), auf allen Seiten gleich: Städte, Linien, Autobahnen, Baustellen, Rechtliches.
(() => {
  const STAEDTE = [
    ['Augsburg','augsburg'],
    ['Berlin','berlin'],
    ['Bremen','bremen'],
    ['Cottbus','cottbus'],
    ['Dortmund','dortmund'],
    ['Dresden','dresden'],
    ['Düsseldorf','duesseldorf'],
    ['Erfurt','erfurt'],
    ['Flensburg','flensburg'],
    ['Frankfurt','frankfurt'],
    ['Freiburg','freiburg'],
    ['Fulda','fulda'],
    ['Greifswald','greifswald'],
    ['Göttingen','goettingen'],
    ['Halle (Saale)','halle-saale'],
    ['Hamburg','hamburg'],
    ['Hannover','hannover'],
    ['Hof','hof'],
    ['Kassel','kassel'],
    ['Kempten','kempten'],
    ['Kiel','kiel'],
    ['Koblenz','koblenz'],
    ['Köln','koeln'],
    ['Leipzig','leipzig'],
    ['Magdeburg','magdeburg'],
    ['Mannheim','mannheim'],
    ['München','muenchen'],
    ['Münster','muenster'],
    ['Nürnberg','nuernberg'],
    ['Oldenburg','oldenburg'],
    ['Osnabrück','osnabrueck'],
    ['Passau','passau'],
    ['Regensburg','regensburg'],
    ['Rostock','rostock'],
    ['Saarbrücken','saarbruecken'],
    ['Schwerin','schwerin'],
    ['Stuttgart','stuttgart'],
    ['Trier','trier'],
    ['Ulm','ulm'],
    ['Würzburg','wuerzburg']];
  const nav = document.querySelector('.pnav');
  if (!nav || nav.querySelector('.mehr')) return;
  const css = document.createElement('style');
  css.textContent = `.pnav{position:relative}
.pnav .mehr{flex:0 0 auto;border:0;background:transparent;color:inherit;font:600 13px Archivo,system-ui,sans-serif;padding:6px 8px;border-radius:7px;cursor:pointer;opacity:.75;white-space:nowrap}
.pnav .mehr:hover,.pnav .mehr[aria-expanded=true]{opacity:1}
.mehr-box{position:absolute;right:0;top:calc(100% + 6px);z-index:2000;width:min(300px,calc(100vw - 24px));max-height:min(70vh,560px);overflow:auto;background:var(--bg,#fff);color:var(--ink,#111);border:1px solid var(--line,#e3e6ea);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.28);padding:8px;text-align:left;font:500 14px/1.35 Archivo,system-ui,sans-serif}
.mehr-box a{display:flex;align-items:center;gap:8px;padding:9px 10px;border-radius:8px;color:inherit;text-decoration:none;min-height:40px}
.mehr-box a:hover{background:rgba(127,127,127,.12)}
.mehr-box .g{font:700 11px Archivo,system-ui;letter-spacing:.04em;text-transform:uppercase;opacity:.6;padding:10px 10px 4px}
.mehr-box details summary{cursor:pointer;padding:9px 10px;border-radius:8px;min-height:40px;display:flex;align-items:center;gap:8px;list-style:none}
.mehr-box details summary::-webkit-details-marker{display:none}
.mehr-box details summary::after{content:'▾';margin-left:auto;opacity:.6}
.mehr-box .st{display:grid;grid-template-columns:1fr 1fr;padding:0 4px 6px}
.mehr-box .st a{min-height:34px;padding:6px;font-size:13px}
.mehr-box .klein{display:flex;flex-wrap:wrap;gap:2px 10px;border-top:1px solid var(--line,#e3e6ea);margin-top:6px;padding:8px 10px 2px;font-size:12px}
.mehr-box .klein a{display:inline;min-height:0;padding:0;opacity:.75;text-decoration:underline}
@media(max-width:600px){.mehr-box{position:fixed;left:10px;right:10px;top:auto;bottom:10px;width:auto;max-height:78vh}}`;
  document.head.appendChild(css);
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'mehr'; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-haspopup', 'true');
  b.innerHTML = '☰ <span>Mehr</span>';
  const box = document.createElement('div');
  box.className = 'mehr-box'; box.hidden = true; box.setAttribute('role', 'menu');
  box.innerHTML = `<div class="g">Mehr entdecken</div>
<details><summary>🏙️ Städte <span style="opacity:.6;font-size:12px">40</span></summary><div class="st">${STAEDTE.map(([n, s]) => `<a href="/stadt/${s}/">${n}</a>`).join('')}</div><a href="/stadt/" style="font-size:13px">Alle Städte im Überblick →</a></details>
<a href="/linie/">🚌 Hamburger Linien</a>
<a href="/autobahn/">🛣️ Autobahnen</a>
<a href="/baustellen/">🚧 Baustellen in Städten</a>
<a href="/wetter/">❄️ Bahn und Bus bei Schnee und Sturm</a>
<a href="/unfaelle/">🚑 Unfälle bei Glätte und Regen</a>
<div class="klein"><a href="/impressum.html">Impressum</a><a href="/datenschutz.html">Datenschutz</a><a href="#" data-einst>Datenschutz-Einstellungen</a></div>`;
  nav.appendChild(b); nav.appendChild(box);
  const zu = () => { box.hidden = true; b.setAttribute('aria-expanded', 'false') };
  b.addEventListener('click', e => { e.stopPropagation(); box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden)) });
  document.addEventListener('click', e => { if (!box.hidden && !box.contains(e.target)) zu() });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') zu() });
  box.querySelector('[data-einst]').addEventListener('click', e => {
    e.preventDefault(); zu();
    window.StaucastDatenschutz?.zeige();
  });
})();

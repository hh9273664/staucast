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
.pnav .mehr{flex:0 0 auto;border:0;background:transparent;color:inherit;font:600 13px Archivo,system-ui,sans-serif;padding:6px 8px;border-radius:7px;cursor:pointer;white-space:nowrap}
.pnav .mehr:hover,.pnav .mehr[aria-expanded=true]{color:var(--ink,inherit)}
.mehr-box{position:fixed;z-index:3000;top:50%;left:50%;transform:translate(-50%,-50%);width:min(560px,calc(100vw - 24px));max-height:min(86vh,680px);overflow:auto;
 background:light-dark(#fff,#151a21);color:light-dark(#111,#e9edf2);border:1px solid light-dark(#d9dde2,#2f3742);border-radius:16px;
 box-shadow:0 0 0 100vmax rgba(0,0,0,.55),0 16px 40px rgba(0,0,0,.45);padding:18px 20px 16px;text-align:left;font:500 14px/1.4 Archivo,system-ui,sans-serif}
.mehr-box .kopf{display:flex;align-items:center;justify-content:space-between;margin:0 0 12px}.mehr-box .kopf b{font-size:18px}
.mehr-box .zu{border:0;background:none;color:inherit;font-size:20px;cursor:pointer;padding:2px 6px}
.mehr-box .g{font:700 12px Archivo,system-ui;letter-spacing:.04em;text-transform:uppercase;color:light-dark(#5b6470,#98a2ae);margin:14px 0 8px}
.mehr-box .kacheln{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.mehr-box .kacheln a{display:flex;gap:10px;align-items:flex-start;padding:11px 12px;border:1px solid light-dark(#d9dde2,#2f3742);border-radius:12px;color:inherit;text-decoration:none;min-height:64px}
.mehr-box .kacheln a:hover{border-color:#9b1520;background:light-dark(#fbf3f4,#1d1418)}
.mehr-box .kacheln .i{font-size:22px;line-height:1}.mehr-box .kacheln b{display:block;font-size:14px}.mehr-box .kacheln small{display:block;color:light-dark(#5b6470,#98a2ae);font-size:12px;margin-top:2px}
.mehr-box .st{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:6px}
.mehr-box .st a{padding:7px 9px;border:1px solid light-dark(#d9dde2,#2f3742);border-radius:999px;color:inherit;text-decoration:none;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mehr-box .st a:hover{border-color:#9b1520}
.mehr-box .klein{display:flex;flex-wrap:wrap;gap:4px 14px;border-top:1px solid light-dark(#e3e6ea,#262c35);margin-top:16px;padding-top:12px;font-size:12px}
.mehr-box .klein a{color:light-dark(#5b6470,#98a2ae)}
@media(max-width:520px){.mehr-box .kacheln{grid-template-columns:1fr}.mehr-box .kacheln a{min-height:0}}`;
  document.head.appendChild(css);
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'mehr'; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-haspopup', 'dialog');
  b.innerHTML = '☰ <span>Mehr</span>';
  const box = document.createElement('div');
  box.className = 'mehr-box'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Mehr entdecken');
  const k = (href, i, t, s) => `<a href="${href}"><span class="i">${i}</span><span><b>${t}</b><small>${s}</small></span></a>`;
  box.innerHTML = `<div class="kopf"><b>Mehr entdecken</b><button type="button" class="zu" aria-label="Schließen">✕</button></div>
<div class="kacheln">
${k('/wetter/', '❄️', 'Bei Schnee und Sturm', 'So viel später sind Bahn und Bus, je Stadt')}
${k('/unfaelle/', '🚑', 'Unfälle bei Glätte', '10 Jahre Unfallatlas nach Straßenzustand')}
${k('/stau/', '🚗', 'Stau in deiner Stadt', 'Staus und Stauzeiten rund um 40 Städte')}
${k('/autobahn/', '🛣️', 'Autobahnen', 'Staus und Baustellen je Autobahn')}
${k('/baustellen/', '🚧', 'Baustellen in Städten', 'Sperrungen heute')}
${k('/linie/', '🚌', 'Hamburger Linien', 'Pünktlichkeit jeder Linie')}
${k('/stadt/', '🏙️', 'Alle 40 Städte', 'Bus, Bahn und Wetter im Überblick')}
</div>
<div class="g">Städte</div><div class="st">${STAEDTE.map(([n, s]) => `<a href="/stadt/${s}/">${n}</a>`).join('')}</div>
<div class="g">Einstellungen</div><div class="klein"><a href="/impressum.html">Impressum</a><a href="/datenschutz.html">Datenschutz</a><a href="#" data-einst>Datenschutz-Einstellungen</a></div>`;
  document.body.appendChild(box);
  nav.appendChild(b);
  const zu = () => { box.hidden = true; b.setAttribute('aria-expanded', 'false') };
  b.addEventListener('click', e => { e.stopPropagation(); box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden)) });
  document.addEventListener('click', e => { if (!box.hidden && !box.contains(e.target)) zu() });
  box.querySelector('.zu').addEventListener('click', zu);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') zu() });
  box.querySelector('[data-einst]').addEventListener('click', e => {
    e.preventDefault(); zu();
    window.StaucastDatenschutz?.zeige();
  });
})();

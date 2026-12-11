// Einfach oder Experte: Im einfachen Modus sieht man nur das Wichtigste. Der Expertenmodus zeigt alle Zahlen,
// Filter und Hinweise. Die Wahl bleibt nur in diesem Browser gespeichert (localStorage), kein Cookie.
//   class="nur-experte"   nur im Expertenmodus sichtbar
//   class="nur-einfach"   nur im einfachen Modus sichtbar
//   <ol class="kurz">     im einfachen Modus nur die ersten 3 Einträge
//   <details class="x-auf"> im Expertenmodus automatisch aufgeklappt
//   window.addEventListener('modus', e => e.detail.experte)
(() => {
  const KEY = 'staucast-experte';
  const root = document.documentElement;
  let an = false;
  try { an = localStorage.getItem(KEY) === '1'; } catch (e) {}
  root.classList.toggle('experte', an);

  const st = document.createElement('style');
  st.textContent = `
html:not(.experte) .nur-experte, html.experte .nur-einfach{display:none!important}
html:not(.experte) ol.kurz>li:nth-child(n+4){display:none}
.xmode{display:flex;align-items:center;gap:10px;border:1px solid var(--line,#2a3039);border-radius:10px;padding:6px 10px;margin:4px 0 10px;cursor:pointer;font:600 13px Archivo,system-ui,sans-serif;color:inherit;background:none;width:100%;text-align:left}
.xmode small{font-weight:400;color:var(--mute,#98a2ae);font-size:12px;margin-left:6px}
.xmode .sw{margin-left:auto;flex:none;width:38px;height:22px;border-radius:11px;background:#3a414b;position:relative;transition:background .15s}
.xmode .sw::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .15s}
.xmode[aria-checked="true"] .sw{background:#2ea836}
.xmode[aria-checked="true"] .sw::after{transform:translateX(16px)}`;
  document.head.appendChild(st);

  const openAll = () => {
    if (an) document.querySelectorAll('details.x-auf:not([open])').forEach(d => { d.open = true; });
  };

  const setze = v => {
    an = v;
    root.classList.toggle('experte', an);
    try { an ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch (e) {}
    document.querySelectorAll('.xmode').forEach(b => b.setAttribute('aria-checked', String(an)));
    if (!an) document.querySelectorAll('details.x-auf[open]').forEach(d => { d.open = false; });
    openAll();
    dispatchEvent(new CustomEvent('modus', { detail: { experte: an } }));
  };

  const go = () => {
    const p = document.querySelector('.panel');
    if (p && !p.querySelector('.xmode')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'xmode';
      b.setAttribute('role', 'switch');
      b.setAttribute('aria-checked', String(an));
      b.innerHTML = '<span>Expertenmodus<small>mehr Zahlen und Filter</small></span><span class="sw" aria-hidden="true"></span>';
      b.addEventListener('click', () => setze(!an));
      // Oben, direkt unter Überschrift und Untertitel (Live-Karte: am Anfang des einklappbaren Teils).
      const body = p.querySelector('.body');
      const subs = p.querySelectorAll(':scope > .sub, :scope > #hhTeil > .sub');
      if (body) body.prepend(b);
      else if (subs.length) subs[subs.length - 1].after(b);
      else p.prepend(b);
    }
    new MutationObserver(openAll).observe(p || document.body, { childList: true, subtree: true });
    openAll();
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go) : go();
  window.Staucast = Object.assign(window.Staucast || {}, { experte: () => an });
})();

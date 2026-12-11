// Themenseiten: Staus auf einer Autobahn live nachladen (alle 2 Minuten), ohne dass die Seite neu gebaut werden muss.
(() => {
  const S = window.SEITE || {};
  if (S.typ !== 'autobahn') return;
  const URL = 'https://motis.staucast.de/daten/autobahn.json';
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const el = document.getElementById('jetzt');
  async function laden() {
    try {
      const d = await (await fetch(URL, { cache: 'no-store' })).json();
      const m = d.meldungen.filter(x => x.road === S.road);
      const staus = m.filter(x => x.art === 'stau' || x.art === 'stockend'), sonst = m.filter(x => x.art !== 'stau' && x.art !== 'stockend');
      const li = x => `<li><b>${esc(x.titel)}</b><br>${esc(x.richtung || '')} · ${x.art === 'stau' ? 'Stau' : x.art === 'stockend' ? 'stockend' : 'Meldung'}${x.verlust ? `, +${x.verlust} min` : ''}${x.text?.length ? ` · ${esc(x.text.join(', '))}` : ''}</li>`;
      const zeit = new Date(d.stand).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      el.innerHTML = `<h2>${esc(S.road)}: Staus und Sperrungen jetzt</h2>` +
        (staus.length ? `<p class="lead">Gerade <b>${staus.length} ${staus.length === 1 ? 'Stau' : 'Staus'}</b> oder stockender Verkehr auf der ${esc(S.road)}.</p><ul class="liste">${staus.map(li).join('')}</ul>`
          : `<p class="lead">Gerade kein gemeldeter Stau auf der ${esc(S.road)}.</p>`) +
        (sonst.length ? `<h3>Weitere Meldungen</h3><ul class="liste">${sonst.map(li).join('')}</ul>` : '') +
        `<p class="mute">Stand ${zeit} Uhr, Autobahn GmbH des Bundes. Aktualisiert sich von selbst.</p>`;
    } catch (e) { /* Stand vom Bauen der Seite bleibt stehen */ }
  }
  laden(); setInterval(() => { if (!document.hidden) laden() }, 120e3);
})();

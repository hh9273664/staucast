// Themenseiten: Staus auf einer Autobahn live nachladen (alle 2 Minuten), ohne dass die Seite neu gebaut werden muss.
(() => {
  const S = window.SEITE || {};
  if (S.typ !== 'autobahn' && S.typ !== 'stau') return;
  const URL = 'https://motis.staucast.de/daten/autobahn.json';
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const el = document.getElementById('jetzt');
  async function laden() {
    try {
      const d = await (await fetch(URL, { cache: 'no-store' })).json();
      // Stau je Stadt: alle Meldungen mit einem Punkt im Umkreis, sonst die eine Autobahn
      const km = (a, b) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * Math.cos(a[0] * Math.PI / 180));
      const m = S.typ === 'stau' ? d.meldungen.filter(x => x.g?.some(p => km(S.c, p) <= S.r)) : d.meldungen.filter(x => x.road === S.road);
      const wo = S.typ === 'stau' ? `rund um ${esc(S.name)}` : `auf der ${esc(S.road)}`;
      const staus = m.filter(x => x.art === 'stau' || x.art === 'stockend'), sonst = m.filter(x => x.art !== 'stau' && x.art !== 'stockend');
      const li = x => `<li><b>${S.typ === 'stau' ? esc(x.road) + ' ' : ''}${esc(x.titel)}</b><br>${esc(x.richtung || '')} · ${x.art === 'stau' ? 'Stau' : x.art === 'stockend' ? 'stockend' : 'Meldung'}${x.verlust ? `, +${x.verlust} min` : ''}${x.text?.length ? ` · ${esc(x.text.join(', '))}` : ''}</li>`;
      const zeit = new Date(d.stand).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      el.innerHTML = (S.typ === 'stau' ? `<h2>Stau rund um ${esc(S.name)} jetzt</h2>` : `<h2>${esc(S.road)}: Staus und Sperrungen jetzt</h2>`) +
        (staus.length ? `<p class="lead">Gerade <b>${staus.length} ${staus.length === 1 ? 'Stau' : 'Staus'}</b> oder stockender Verkehr ${wo}.</p><ul class="liste">${staus.map(li).join('')}</ul>`
          : `<p class="lead">Gerade kein gemeldeter Stau ${wo}.</p>`) +
        (sonst.length ? `<h3>Weitere Meldungen</h3><ul class="liste">${sonst.map(li).join('')}</ul>` : '') +
        `<p class="mute">Stand ${zeit} Uhr, Autobahn GmbH des Bundes. Aktualisiert sich von selbst.</p>`;
    } catch (e) { /* Stand vom Bauen der Seite bleibt stehen */ }
  }
  laden(); setInterval(() => { if (!document.hidden) laden() }, 120e3);
})();

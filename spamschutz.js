// Spamschutz: E-Mail-Adressen stehen nicht im Quelltext, sondern werden erst im Browser zusammengesetzt.
// <a class="em" data-n="kontakt" data-d="staucast" data-t="de">kontakt (at) staucast (punkt) de</a>
document.querySelectorAll('a.em').forEach(a => {
  const m = a.dataset.n + String.fromCharCode(64) + a.dataset.d + '.' + a.dataset.t;
  a.href = 'mai' + 'lto:' + m;
  a.textContent = m;
});

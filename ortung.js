// Ortung: Knopf auf der Karte, zeigt den eigenen Standort als blauen Punkt mit Richtungspfeil.
// 1. Tippen: Standort suchen und die Karte folgt. Karte verschieben: Folgen endet, Punkt bleibt.
// 2. Tippen (während die Karte folgt): Ortung aus.
// Der Standort bleibt im Browser, er wird nirgends hingeschickt.
(function () {
  'use strict';
  window.HHOrtung = function (map, opts) {
    opts = opts || {};
    if (!('geolocation' in navigator)) return;
    const css = `
.ort-btn{width:40px;height:40px;border-radius:10px;border:1px solid rgba(127,127,127,.35);background:light-dark(#fff,#151a22);color:light-dark(#1d2633,#e8edf3);display:grid;place-items:center;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.25);padding:0}
.ort-btn svg{width:20px;height:20px}
.ort-btn.an{color:#2f81f7}.ort-btn.folgt{background:#2f81f7;color:#fff;border-color:#2f81f7}
.ort-btn.sucht svg{animation:ortpuls 1s ease-in-out infinite}
@keyframes ortpuls{50%{opacity:.35}}
.ort-ich{position:relative;width:22px;height:22px}
.ort-ich .p{position:absolute;inset:4px;border-radius:50%;background:#2f81f7;border:2.5px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.2),0 1px 6px rgba(0,0,0,.4)}
.ort-ich .k{position:absolute;left:50%;top:50%;width:0;height:0;transform-origin:0 0;display:none}
.ort-ich .k::before{content:"";position:absolute;left:-12px;top:-30px;width:24px;height:22px;background:linear-gradient(to top,rgba(47,129,247,.95),rgba(47,129,247,.15));clip-path:polygon(50% 100%,0 0,100% 0)}
.ort-hinweis{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:1000;background:rgba(20,24,31,.92);color:#fff;padding:9px 14px;border-radius:10px;font:500 13px system-ui;max-width:90vw;text-align:center}`;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

    const PFEIL = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 3 3 10.5l7.2 2.3L12.5 20z"/></svg>';
    let btn, watch = null, folgen = false, erstes = true, punkt = null, kreis = null, richtung = null, kompass = null, zuletzt = null;

    const Ctl = L.Control.extend({
      options: { position: opts.position || 'bottomright' },
      onAdd() {
        btn = L.DomUtil.create('button', 'ort-btn');
        btn.type = 'button'; btn.title = 'Meinen Standort zeigen'; btn.setAttribute('aria-label', 'Meinen Standort zeigen');
        btn.innerHTML = PFEIL;
        L.DomEvent.disableClickPropagation(btn);
        L.DomEvent.on(btn, 'click', klick);
        return btn;
      }
    });
    new Ctl().addTo(map);
    // eigene Ebene über Fahrzeugen und Schildern, aber unter Popups
    if (!map.getPane('ortung')) { map.createPane('ortung').style.zIndex = 680; map.getPane('ortung').style.pointerEvents = 'none'; }

    function hinweis(t) {
      const d = document.createElement('div'); d.className = 'ort-hinweis'; d.textContent = t;
      document.body.appendChild(d); setTimeout(() => d.remove(), 4500);
    }
    function zustand() {
      btn.classList.toggle('an', watch !== null);
      btn.classList.toggle('folgt', watch !== null && folgen);
      btn.classList.toggle('sucht', watch !== null && !zuletzt);
      btn.title = watch === null ? 'Meinen Standort zeigen' : folgen ? 'Ortung ausschalten' : 'Wieder zu meinem Standort';
    }
    function drehen() {
      if (!punkt) return;
      const k = punkt.getElement() && punkt.getElement().querySelector('.k');
      if (!k) return;
      const r = richtung !== null ? richtung : kompass;
      k.style.display = r === null ? 'none' : 'block';
      if (r !== null) k.style.transform = `rotate(${r}deg)`;
    }
    function ort(p) {
      const ll = [p.coords.latitude, p.coords.longitude], acc = p.coords.accuracy || 0;
      zuletzt = ll;
      // Fahrtrichtung aus dem GPS, nur wenn man sich bewegt; sonst Kompass
      richtung = (p.coords.heading != null && !isNaN(p.coords.heading) && (p.coords.speed || 0) > 0.7) ? p.coords.heading : null;
      if (!punkt) {
        kreis = L.circle(ll, { radius: acc, color: '#2f81f7', weight: 1, opacity: .5, fillColor: '#2f81f7', fillOpacity: .12, interactive: false, pane: 'ortung' }).addTo(map);
        punkt = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="ort-ich"><div class="k"></div><div class="p"></div></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false, keyboard: false, pane: 'ortung' }).addTo(map);
      } else { punkt.setLatLng(ll); kreis.setLatLng(ll).setRadius(acc); }
      drehen();
      if (folgen) {
        if (erstes) map.setView(ll, Math.max(map.getZoom(), 16), { animate: true });
        else map.panTo(ll, { animate: true });
      }
      erstes = false; zustand();
    }
    function fehler(e) {
      hinweis(e.code === 1 ? 'Standort nicht freigegeben. Du kannst ihn in den Browser-Einstellungen erlauben.' : 'Standort gerade nicht verfügbar.');
      if (e.code === 1) aus(); else zustand();
    }
    function kompassAn() {
      const h = ev => {
        let r = null;
        if (typeof ev.webkitCompassHeading === 'number') r = ev.webkitCompassHeading;            // iPhone
        else if (ev.absolute && typeof ev.alpha === 'number') r = (360 - ev.alpha) % 360;        // Android
        if (r !== null) { kompass = r; drehen(); }
      };
      const los = () => { window.addEventListener('deviceorientationabsolute', h); window.addEventListener('deviceorientation', h); kompassAn.h = h; };
      // iPhone fragt einmal nach Erlaubnis, das geht nur direkt nach einem Tippen
      if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function')
        DeviceOrientationEvent.requestPermission().then(s => { if (s === 'granted') los(); }).catch(() => {});
      else los();
    }
    function an() {
      folgen = true; erstes = true; zuletzt = null;
      watch = navigator.geolocation.watchPosition(ort, fehler, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
      kompassAn(); zustand();
    }
    function aus() {
      if (watch !== null) navigator.geolocation.clearWatch(watch);
      watch = null; folgen = false; zuletzt = null; richtung = null; kompass = null;
      if (kompassAn.h) { window.removeEventListener('deviceorientationabsolute', kompassAn.h); window.removeEventListener('deviceorientation', kompassAn.h); }
      if (punkt) { map.removeLayer(punkt); map.removeLayer(kreis); punkt = kreis = null; }
      zustand();
    }
    function klick() {
      if (watch === null) an();
      else if (!folgen) { folgen = true; if (zuletzt) map.setView(zuletzt, Math.max(map.getZoom(), 16)); zustand(); }
      else aus();
    }
    // Wer die Karte selbst verschiebt, will nicht mehr mitgezogen werden
    map.on('dragstart', () => { if (folgen) { folgen = false; zustand(); } });
  };
})();

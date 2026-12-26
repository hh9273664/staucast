"""Stadtseiten: je Stadt eine eigene Seite unter /stadt/<name>/ (für Suchmaschinen und zum Teilen).

  python stadt.py _site     # Seiten nach _site/stadt/ schreiben und _site/sitemap.xml ergänzen (GitHub Action)
  python stadt.py .         # zum lokalen Ansehen (ohne Sitemap), Ordner stadt/ ist in .gitignore

Fest in der Seite (für Google lesbar): wie pünktlich die Züge am Hauptbahnhof und in der Gegend sind,
getrennt nach Wetter, aus data/bahn.json. Live im Browser (stadt.js): Wetter, Warnungen, Abfahrten.
"""
import html, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = "https://staucast.de"

def slug(s):
    s = s.lower()
    for a, b in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        s = s.replace(a, b)
    return "-".join("".join(c if c.isalnum() else " " for c in s).split())


def e(s):
    return html.escape(str(s), quote=True)


ART = [("F", "Fernverkehr", "ICE, IC, EC"), ("R", "Regionalverkehr", "RE, RB"), ("S", "S-Bahn", "S-Bahn")]
WX = [("alle", "Alle"), ("t", "Trocken"), ("n", "Regen"), ("s", "Schnee"), ("w", "Sturm")]


def pct(x, nd=0):
    return f"{x:.{nd}f}".replace(".", ",")


def late(x):  # [Halte, verspätet, ausgefallen, …]
    return x[1] / (x[0] - x[2]) * 100 if x and x[0] - x[2] > 0 else None


def canc(x):
    return x[2] / x[0] * 100 if x and x[0] else None


def tabelle(v, mind):
    rows = []
    for k, name, _ in ART:
        a = v.get(k) or {}
        if not a.get("alle") or a["alle"][0] - a["alle"][2] < mind * 3:
            continue
        cells = []
        for w, _ in WX:
            x = a.get(w)
            ok = x and x[0] - x[2] >= mind
            cells.append(f'<td class="n w-{w}">{pct(late(x))} %</td>' if ok else f'<td class="n mute w-{w}">–</td>')
        rows.append(f"<tr><th scope=row>{name}</th>{''.join(cells)}</tr>")
    if not rows:
        return ""
    head = "".join(f'<th class="n w-{w}" scope=col>{n}</th>' for w, n in WX)
    return f'<table><thead><tr><th></th>{head}</tr></thead><tbody>{"".join(rows)}</tbody></table>'


KARTEN = [("t", "☀️", "Trocken"), ("n", "🌧️", "Regen"), ("s", "❄️", "Schnee"), ("w", "🌪️", "Sturm")]


def karten(v_bh, v_ort, dbname, stadt, zr):
    """Vier Kacheln oben: Anteil verspäteter Züge je Wetter, alle Zugarten zusammen."""
    def summe(v, w):
        s = [0, 0, 0]
        for k, _, _ in ART:
            x = (v or {}).get(k, {}).get(w)
            if x:
                s = [s[0] + x[0], s[1] + x[1], s[2] + x[2]]
        return s if s[0] - s[2] >= 150 else None
    for v, wo in ((v_bh, f"am {dbname}"), (v_ort, f"in der Gegend um {stadt}")):
        werte = {w: summe(v, w) for w, _, _ in KARTEN}
        if werte["t"] and sum(1 for x in werte.values() if x) >= 3:
            break
    else:
        return ""
    t0 = late(werte["t"])
    out = []
    for w, ic, name in KARTEN:
        x = werte[w]
        if not x:
            out.append(f'<button type="button" class="wk" data-w="{w}" disabled><span class="i" aria-hidden="true">{ic}</span><span class="t">{name}</span><b>–</b><small>zu wenig Daten</small></button>')
            continue
        l = late(x)
        ton = "g" if w == "t" or l <= t0 * 1.1 else "y" if l <= t0 * 1.4 else "r"
        vgl = "" if w == "t" else f" · {'+' if l >= t0 else '−'}{pct(abs(l / t0 - 1) * 100)} %"
        out.append(f'<button type="button" class="wk {ton}" data-w="{w}" aria-pressed="false"><span class="i" aria-hidden="true">{ic}</span>'
                   f'<span class="t">{name}</span><b>{pct(l)} %</b><small>zu spät{vgl}</small></button>')
    return (f'<div class="wkarten" role="group" aria-label="Verspätungen nach Wetter">{"".join(out)}</div>'
            f'<p class="mute wk-hinweis">Züge {e(wo)}, mindestens 6 Minuten zu spät, {e(zr)}. Antippen für Fern-, Regional- und S-Bahn-Verkehr.</p>')


def satz(stadt, v, wo):
    """Ein Satz mit dem stärksten Wettereffekt, für Leser und Suchmaschinen."""
    best = None
    for k, name, _ in ART:
        a = v.get(k) or {}
        t = a.get("t")
        if not t or t[0] - t[2] < 300:
            continue
        for w, wn in (("n", "Regen"), ("s", "Schnee"), ("w", "Sturm")):
            x = a.get(w)
            if x and x[0] - x[2] >= 300 and late(t):
                f = late(x) / late(t)
                if best is None or f > best[0]:
                    best = (f, name, wn, late(x), late(t))
    if not best:
        return ""
    f, name, wn, lx, lt = best
    mehr = "mehr" if f >= 1.05 else "weniger" if f <= .95 else "etwa gleich viele"
    if mehr == "etwa gleich viele":
        return f"<p>{wo}: Bei {wn} sind im {name} etwa genauso viele Züge zu spät wie bei trockenem Wetter ({pct(lx)} % gegen {pct(lt)} %).</p>"
    return (f"<p>{wo}: Bei {wn} sind im {name} <b>{pct(lx)} %</b> der Züge mindestens 6 Minuten zu spät, "
            f"bei trockenem Wetter {pct(lt)} %. Das sind {pct(abs(f - 1) * 100)} % {mehr}.</p>")


MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]


def zeitraum(ms):
    if not ms:
        return ""
    a, b = ms[0], ms[-1]
    f = lambda m: f"{MONATE[int(m[5:7]) - 1]} {m[:4]}"
    return f(a) if a == b else f"{f(a)} bis {f(b)}"


def footer(alle, jetzt=None):
    links = " · ".join(
        f'<a href="/stadt/{slug(s)}/"{" aria-current=page" if s == jetzt else ""}>{e(s)}</a>' for s in alle)
    return (f'<footer><h2>Andere Städte</h2><p class="staedte">{links}</p>'
            f'<p class="staedte">{f"<a href=/stau/{slug(jetzt)}/>Stau rund um {e(jetzt)}</a> · " if jetzt else ""}<a href="/stau/">Stau in Städten</a> · <a href="/autobahn/">Stau auf Autobahnen</a> · <a href="/baustellen/">Baustellen in Städten</a> · <a href="/linie/">Hamburger Linien</a></p>'
            '<p class="mute">Statistik nur mit deiner Einwilligung. <a href="/impressum.html">Impressum</a> · '
            '<a href="/datenschutz.html">Datenschutz</a></p></footer>')


def seite(stadt, info, d, alle):
    stop, stopname, lat, lon, dbname = info
    s = slug(stadt)
    url = f"{SITE}/stadt/{s}/"
    bh = next((b for b in d["bahnhoefe"] if b[0] == dbname), None)
    ort = d["orte"].get(stadt, {}).get("s", {})
    zr = zeitraum(d.get("monate"))
    t_bh = tabelle(bh[3], 30) if bh else ""
    t_ort = tabelle(ort, 100)
    hh = stadt == "Hamburg"
    cfg = json.dumps({"name": stadt, "lat": lat, "lon": lon, "stop": stop, "halt": stopname}, ensure_ascii=False)
    desc = (f"Verspätungen von Bus, Bahn, Tram und U-Bahn in {stadt} live, Abfahrten am {stopname}, Wetter und Unwetterwarnungen – "
            f"und wie pünktlich Züge dort bei Regen, Schnee und Sturm sind.")
    route = f"/route.html?von={lat:.4f},{lon:.4f},{stopname}".replace(" ", "%20")
    stat = ""
    if t_bh or t_ort:
        stat = f'<section id="puenktlich"><h2>Wie pünktlich sind die Züge in {e(stadt)}?</h2>'
        stat += f'<p class="mute">Anteil der Halte mit mindestens 6 Minuten Verspätung, wie bei der Deutschen Bahn. Zeitraum: {e(zr)}.</p>'
        if t_bh:
            stat += f"<h3>{e(dbname)}</h3>" + satz(stadt, bh[3], e(dbname)) + t_bh
        if t_ort:
            stat += f"<h3>Alle Bahnhöfe in der Gegend um {e(stadt)}</h3>" + satz(stadt, ort, f"In der Gegend um {e(stadt)}") + t_ort
        stat += '<p class="mute">Mehr dazu und alle Bahnhöfe auf der Karte: <a href="/bahn.html">Bahn und Wetter</a>.</p></section>'
    karten_html = karten(bh[3] if bh else None, ort, dbname, stadt, zr)
    hhlink = ('<p class="cta"><a href="/karte.html">Live-Karte für Hamburg: Busse, Bahnen und Stau</a></p>' if hh else "")
    ld = json.dumps({"@context": "https://schema.org", "@type": "WebPage", "name": f"Zugverspätungen in {stadt} heute",
                     "url": url, "description": desc, "inLanguage": "de",
                     "about": {"@type": "City", "name": stadt, "geo": {"@type": "GeoCoordinates", "latitude": lat, "longitude": lon}}},
                    ensure_ascii=False)
    return f"""<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Zugverspätungen {e(stadt)} live: Abfahrten {e(stopname)} | Staucast</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{url}">
<meta name="theme-color" content="#0e1116">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Staucast">
<meta property="og:locale" content="de_DE">
<meta property="og:title" content="Zugverspätungen {e(stadt)} live: Abfahrten und Wetter">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}/og.png">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">{ld}</script>
<script src="/modus.js"></script>
<link rel="stylesheet" href="/vendor/fonts/archivo.css">
<link rel="stylesheet" href="/legal.css">
<link rel="stylesheet" href="/stadt.css">
</head>
<body>
<main>
<nav class="pnav" aria-label="Seiten"><a href="/">Start</a><a href="/karte.html">Live-Karte</a><a href="/heatmap.html">Heatmap</a><a href="/bahn.html">Züge</a><a href="/rangliste.html">Rangliste</a><a href="/route.html">Route</a></nav>
<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">Zugverspätungen in {e(stadt)} heute</h1>
<p class="sub">Bus, Bahn und Wetter live</p>
<p class="lead">Wie pünktlich Busse, Straßenbahnen, U- und S-Bahnen in {e(stadt)} gerade sind, die Abfahrten am {e(stopname)} in Echtzeit, Wetter und amtliche Warnungen – und wie stark Regen, Schnee und Sturm die Züge hier bremsen.</p>
{karten_html}
{hhlink}
<section class="live" id="wetter" aria-live="polite"><h2>Wetter in {e(stadt)}</h2><p class="mute">Wird geladen …</p></section>
<section class="live" id="oepnv" aria-live="polite"><h2>Bus und Bahn in {e(stadt)} jetzt</h2><p class="mute">Wird geladen …</p></section>
<section class="live" id="abfahrten" aria-live="polite"><h2>Abfahrten {e(stopname)}</h2><p class="mute">Wird geladen …</p></section>
<p class="cta"><a href="{e(route)}">Route ab {e(stopname)} planen – mit Bahn, Auto, Rad oder zu Fuß</a></p>
{stat}
<p class="mute quelle">Quellen: Fahrplan und Echtzeit DELFI (über den eigenen Routing-Server), Wetter und Warnungen Deutscher Wetterdienst über Bright Sky, Pünktlichkeit Deutsche Bahn (Timetables-API, Archiv von piebro/deutsche-bahn-data, CC BY 4.0).</p>
{footer(alle, stadt)}
</main>
<script>window.STADT={cfg}</script>
<script src="/stadt.js" defer></script>
<script src="/stadtwahl.js" defer></script>
<script src="/menue.js" defer></script><script src="/hintergrund.js" defer></script><script src="/zaehler.js" defer></script>
</body>
</html>
"""


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    d = json.load(open(os.path.join(HERE, "data", "bahn.json"), encoding="utf-8"))
    st = json.load(open(os.path.join(HERE, "stadt-bahnhoefe.json"), encoding="utf-8"))
    alle = sorted(st, key=lambda s: s.replace("Ä", "A").replace("Ö", "O").replace("Ü", "U"))
    for stadt in alle:
        x = st[stadt]
        info = (x["stop"], x["stopName"], x["ll"][0], x["ll"][1], x["db"])
        p = os.path.join(out, "stadt", slug(stadt))
        os.makedirs(p, exist_ok=True)
        with open(os.path.join(p, "index.html"), "w", encoding="utf-8", newline="\n") as f:
            f.write(seite(stadt, info, d, alle))
    # Übersicht
    os.makedirs(os.path.join(out, "stadt"), exist_ok=True)
    liste = "".join(f'<li><a href="/stadt/{slug(s)}/">{e(s)}</a></li>' for s in alle)
    with open(os.path.join(out, "stadt", "index.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(f"""<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Zugverspätungen und Wetter in deutschen Städten | Staucast</title>
<meta name="description" content="Abfahrten mit Verspätungen in Echtzeit, Wetter und Pünktlichkeit bei Regen, Schnee und Sturm für {len(alle)} Städte in Deutschland.">
<link rel="canonical" href="{SITE}/stadt/"><link rel="icon" href="/icon.svg" type="image/svg+xml">
<meta property="og:type" content="website"><meta property="og:site_name" content="Staucast"><meta property="og:locale" content="de_DE">
<meta property="og:title" content="Zugverspätungen und Wetter in deutschen Städten"><meta property="og:url" content="{SITE}/stadt/"><meta property="og:image" content="{SITE}/og.png"><meta name="twitter:card" content="summary_large_image">
<script src="/modus.js"></script><link rel="stylesheet" href="/vendor/fonts/archivo.css"><link rel="stylesheet" href="/legal.css"><link rel="stylesheet" href="/stadt.css"></head>
<body><main><nav class="pnav" aria-label="Seiten"><a href="/">Start</a><a href="/karte.html">Live-Karte</a><a href="/heatmap.html">Heatmap</a><a href="/bahn.html">Züge</a><a href="/rangliste.html">Rangliste</a><a href="/route.html">Route</a></nav>
<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">Zugverspätungen und Wetter in deutschen Städten</h1><p class="lead">Abfahrten am Hauptbahnhof in Echtzeit, Wetter und wie pünktlich die Züge bei Regen, Schnee und Sturm sind.</p>
<ul class="spalten">{liste}</ul>
<p class="mute">Statistik nur mit deiner Einwilligung. <a href="/impressum.html">Impressum</a> · <a href="/datenschutz.html">Datenschutz</a></p></main>
<script src="/menue.js" defer></script><script src="/hintergrund.js" defer></script><script src="/zaehler.js" defer></script></body></html>
""")
    # Sitemap ergänzen (nur in der fertigen Webseite, nicht im Arbeitsordner)
    sm = os.path.join(out, "sitemap.xml")
    if os.path.abspath(out) != HERE and os.path.exists(sm):
        t = open(sm, encoding="utf-8").read()
        neu = "".join(f"  <url><loc>{SITE}/stadt/{slug(s)}/</loc><changefreq>daily</changefreq><priority>0.7</priority></url>\n"
                      for s in alle if f"/stadt/{slug(s)}/" not in t)
        neu += "" if f"{SITE}/stadt/<" in t else f"  <url><loc>{SITE}/stadt/</loc><changefreq>weekly</changefreq><priority>0.6</priority></url>\n"
        open(sm, "w", encoding="utf-8", newline="\n").write(t.replace("</urlset>", neu + "</urlset>"))
    print(f"{len(alle)} Stadtseiten nach {os.path.join(out, 'stadt')}")


if __name__ == "__main__":
    main()

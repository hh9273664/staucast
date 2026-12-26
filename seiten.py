"""Themenseiten für Suchmaschinen: je Autobahn, je Stadt mit Baustellen-Daten und je Hamburger Linie eine Seite.

  python seiten.py _site    # nach _site/autobahn/, _site/baustellen/, _site/linie/ schreiben, Sitemap ergänzen (GitHub Action)
  python seiten.py .        # zum lokalen Ansehen (ohne Sitemap); die Ordner stehen in .gitignore

Fest in der Seite (für Google lesbar): was beim Bauen bekannt war (Staus, häufigste Staustellen, Baustellen,
Pünktlichkeit, Wetter). Live im Browser (seiten.js): aktuelle Staus und Wetter, ohne dass die Seite neu gebaut wird.
"""
import datetime as dt, html, json, math, os, re, sys, urllib.request
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = "https://staucast.de"
DATEN = "https://motis.staucast.de/daten/"
WXN = ["trocken", "nass", "schnee", "hitze"]
WXL = {"trocken": "trocken", "nass": "Regen", "schnee": "Schnee oder Glätte", "hitze": "Hitze"}
WXI = {'clear-day': '☀️', 'clear-night': '🌙', 'partly-cloudy-day': '⛅', 'partly-cloudy-night': '☁️', 'cloudy': '☁️', 'fog': '🌫️',
       'wind': '💨', 'rain': '🌧️', 'sleet': '🌨️', 'snow': '❄️', 'hail': '🌨️', 'thunderstorm': '⛈️'}
MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]
NAV = ('<nav class="pnav" aria-label="Seiten"><a href="/">Start</a><a href="/karte.html">Live-Karte</a><a href="/heatmap.html">Heatmap</a><a href="/bahn.html">Züge</a><a href="/rangliste.html">Rangliste</a><a href="/route.html">Route</a></nav>')


def e(s):
    return html.escape(str(s), quote=True)


def zahl(x, nd=0):
    return f"{x:,.{nd}f}".replace(",", " ").replace(".", ",").replace(" ", ".")


def datum(s):
    d = dt.date.fromisoformat(s[:10])
    return f"{d.day}. {MONATE[d.month - 1]} {d.year}"


CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "seiten-cache")


def hole(name):
    """Daten vom eigenen Server. Klappt der Abruf nicht, gilt der letzte gespeicherte Stand (data/seiten-cache/),
    damit die Autobahn- und Baustellenseiten nicht verschwinden, wenn der Server kurz nicht erreichbar ist."""
    p = os.path.join(CACHE, name)
    try:
        req = urllib.request.Request(DATEN + name, headers={"User-Agent": "staucast-seiten/1.0"})
        d = json.load(urllib.request.urlopen(req, timeout=30))
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p + ".tmp", "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(p + ".tmp", p)
        return d
    except Exception as x:
        try:
            with open(p, encoding="utf-8") as f:
                print("nicht geladen, nehme gespeicherten Stand:", name, x)
                return json.load(f)
        except Exception:
            print("nicht geladen:", name, x)
            return None


def staedte():
    t = open(os.path.join(HERE, "stadtwahl.js"), encoding="utf-8").read()
    return json.loads(re.search(r"const STAEDTE = (\[.*?\]);", t, re.S)[1])


def slug_stadt(name):  # wie stadt.py
    s = name.lower()
    for a, b in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        s = s.replace(a, b)
    return "-".join("".join(c if c.isalnum() else " " for c in s).split())


def kopf(titel, desc, url, ld=None):
    ld = f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>\n' if ld else ""
    return f"""<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(titel)} | Staucast</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{url}">
<meta name="theme-color" content="#0e1116">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Staucast">
<meta property="og:locale" content="de_DE">
<meta property="og:title" content="{e(titel)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}/og.png">
<meta name="twitter:card" content="summary_large_image">
{ld}<script src="/modus.js"></script>
<link rel="stylesheet" href="/vendor/fonts/archivo.css">
<link rel="stylesheet" href="/legal.css">
<link rel="stylesheet" href="/stadt.css">
<link rel="stylesheet" href="/seiten.css">
</head>
<body>
<main>
{NAV}
"""


def fuss(gruppe, links, cfg=None):
    cfg = f"<script>window.SEITE={json.dumps(cfg, ensure_ascii=False)}</script>\n<script src=\"/seiten.js\" defer></script>\n" if cfg else ""
    n = links.count("<a ")
    # lange Listen (über 200 Linien) zugeklappt: die Links bleiben für Suchmaschinen da, die Seite wird ruhiger
    liste = (f'<details class="alle"><summary>{e(gruppe)} <span class="mute">({n})</span></summary><p class="staedte">{links}</p></details>' if n > 60
             else f'<h2>{e(gruppe)}</h2><p class="staedte">{links}</p>')
    return (f'<footer>{liste}'
            '<p class="staedte"><a href="/stau/">Stau in Städten</a> · <a href="/autobahn/">Alle Autobahnen</a> · <a href="/baustellen/">Baustellen in Städten</a> · '
            '<a href="/linie/">Hamburger Linien</a> · <a href="/wetter/">Verspätungen bei Schnee</a> · <a href="/unfaelle/">Unfälle bei Glätte</a> · <a href="/stadt/">Städte</a></p>'
            '<p class="mute">Statistik nur mit deiner Einwilligung. <a href="/impressum.html">Impressum</a> · '
            f'<a href="/datenschutz.html">Datenschutz</a></p></footer>\n</main>\n{cfg}<script src="/menue.js" defer></script><script src="/hintergrund.js" defer></script><script src="/zaehler.js" defer></script>\n</body>\n</html>\n')


def wetterzeile(wetter, orte):
    """Wetter jetzt in den Städten entlang der Strecke, mit Glätte-Hinweis."""
    teile, glatt = [], []
    for name, sl in orte:
        w = (wetter or {}).get(sl)
        if not w or w.get("temp") is None:
            continue
        g = w["temp"] < 1 and w.get("jetzt") in ("nass", "schnee")
        if g:
            glatt.append(name)
        teile.append(f'<span class="wxo">{WXI.get(w.get("icon"), "")} {e(name)} <b>{zahl(w["temp"])} °C</b>{" ❄️" if g else ""}</span>')
    if not teile:
        return ""
    hinweis = f'<p class="warnung">❄️ Mögliche Glätte: nass und unter 1 °C in {e(", ".join(glatt))}.</p>' if glatt else ""
    return f'<div class="wxreihe">{"".join(teile)}</div>{hinweis}'


# ---- Autobahnen ---------------------------------------------------------------------------------------------------

def autobahnen(out, liste_st, ab_jetzt, ab_stadt, wetter):
    """ab_stadt: {slug: Datei aus autobahn-stadt/}. Gibt die Liste der geschriebenen Pfade zurück."""
    namen = {s[1]: s[0] for s in liste_st}
    roads = {}
    for sl, d in ab_stadt.items():
        if not d:
            continue
        lw = d.get("wx_laeufe") or [0, 0, 0, 0]
        for p in d.get("schwerpunkte", []):
            r = roads.setdefault(p["road"], {"sp": {}, "bau": {}, "orte": set(), "lw": {}})
            k = (p["titel"], p["richtung"])
            if k not in r["sp"] or p["n"] > r["sp"][k]["n"]:
                r["sp"][k] = dict(p, _takt=d.get("takt", 5), _lw=lw, _stadt=sl)
            r["orte"].add(sl)
        for b in d.get("baustellen", []):
            r = roads.setdefault(b["road"], {"sp": {}, "bau": {}, "orte": set(), "lw": {}})
            r["bau"][(b["titel"], b["richtung"])] = b
            r["orte"].add(sl)
    for m in (ab_jetzt or {}).get("meldungen", []):
        roads.setdefault(m["road"], {"sp": {}, "bau": {}, "orte": set(), "lw": {}})
    roads = {k: v for k, v in roads.items() if re.fullmatch(r"A\d{1,3}", k)}
    reihen = sorted(roads, key=lambda a: int(a[1:]))
    links = lambda jetzt: " · ".join(f'<a href="/autobahn/{a.lower()}/"{" aria-current=page" if a == jetzt else ""}>{a}</a>' for a in reihen)
    pfade = []
    for a, r in roads.items():
        jetzt = [m for m in (ab_jetzt or {}).get("meldungen", []) if m["road"] == a]
        staus = [m for m in jetzt if m["art"] in ("stau", "stockend")]
        gew = {}
        for p in r["sp"].values():
            gew[p["_stadt"]] = gew.get(p["_stadt"], 0) + p["n"] * 10
        orte = sorted(r["orte"], key=lambda s: (-gew.get(s, 0), namen.get(s, s)))
        ortsnamen = [namen.get(s, s) for s in orte]
        url = f"{SITE}/autobahn/{a.lower()}/"
        um = f" bei {', '.join(ortsnamen[:3])}" if ortsnamen else ""
        titel = f"{a} Stau aktuell: Staus, Sperrungen, Baustellen"
        desc = (f"Stau auf der {a} jetzt: Staus, Sperrungen und Baustellen{um}, "
                f"dazu die häufigsten Staustellen. Alle 5 Minuten aktuell.")
        h = kopf(titel, desc, url, {"@context": "https://schema.org", "@type": "WebPage", "name": titel, "url": url, "description": desc, "inLanguage": "de"})
        h += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">Stau auf der {a} aktuell</h1>\n'
        h += f'<p class="sub">Staus, Sperrungen, Baustellen und Wetter{e(um)}</p>\n'
        # jetzt (beim Bauen), wird von seiten.js live ersetzt
        if staus:
            li = "".join(f'<li><b>{e(m["titel"])}</b><br>{e(m.get("richtung") or "")} · {"Stau" if m["art"] == "stau" else "stockend"}'
                         f'{f", +{m["verlust"]} min" if m.get("verlust") else ""}</li>' for m in staus[:15])
            jtxt = f'<p class="lead">Gerade {len(staus)} {"Stau" if len(staus) == 1 else "Staus"} oder stockender Verkehr auf der {a}.</p><ul class="liste">{li}</ul>'
        else:
            jtxt = f'<p class="lead">Gerade kein gemeldeter Stau auf der {a}.</p>'
        h += f'<section class="live" id="jetzt" aria-live="polite"><h2>{a}: Staus und Sperrungen jetzt</h2>{jtxt}</section>\n'
        wz = wetterzeile(wetter, [(namen.get(s, s), s) for s in orte])
        if wz:
            h += f'<section id="wetter"><h2>Wetter entlang der {a}</h2>{wz}<p class="mute">Gemessen in den Städten in der Nähe, Deutscher Wetterdienst über Bright Sky.</p></section>\n'
        sp = sorted(r["sp"].values(), key=lambda p: -p["n"])[:12]
        if sp:
            li = []
            for p in sp:
                std = max(range(24), key=lambda i: p["h"][i]) if any(p["h"]) else None
                li.append(f'<li><b>{e(p["titel"])}</b><br>{e(p["richtung"])} · {zahl(p["n"] * p["_takt"])} min Stau oder stockend'
                          f'{f", meist {std}–{std + 1} Uhr" if std is not None else ""}{f", im Schnitt +{zahl(p["v"])} min" if p.get("v") else ""}</li>')
            seit = min((ab_stadt[p["_stadt"]].get("seit") or "") for p in sp)
            h += (f'<section id="haeufig"><h2>Wo es auf der {a} am häufigsten staut</h2>'
                  f'<p class="mute">Alle 5 Minuten aufgezeichnet{f" seit {datum(seit)}" if seit else ""}, im Umkreis von 40 km um {len(orte)} Städte.</p>'
                  f'<ol class="liste">{"".join(li)}</ol>{wxsatz(a, sp)}</section>\n')
        bau = sorted(r["bau"].values(), key=lambda b: (not b.get("voll"), b.get("bis") or "9999"))
        if bau:
            li = "".join(f'<li><b>{e(b["titel"])}</b><br>{e(b["richtung"])}{" · <b>Vollsperrung</b>" if b.get("voll") else ""}'
                         f'{f" · bis {datum(b["bis"])}" if b.get("bis") else ""}{f" · {zahl(b["km"], 1)} km" if b.get("km") else ""}</li>' for b in bau[:25])
            h += (f'<section id="baustellen"><h2>Baustellen auf der {a}</h2><p class="mute">{len(bau)} Baustellen in der Nähe der Städte, die Staucast beobachtet'
                  f'{", die ersten 25" if len(bau) > 25 else ""}.</p><ul class="liste">{li}</ul></section>\n')
        if ortsnamen:
            st = " · ".join(f'<a href="/stadt/{slug_stadt(namen.get(s, s))}/">{e(namen.get(s, s))}</a>' for s in orte)
            h += f'<section><h2>Städte an der {a}</h2><p class="staedte">{st}</p></section>\n'
        h += '<p class="cta"><a href="/karte.html">Alle Staus auf der Live-Karte</a> <a href="/heatmap.html">Stau-Heatmap</a></p>\n'
        h += '<p class="mute quelle">Quellen: Autobahn GmbH des Bundes (verkehr.autobahn.de), Wetter Deutscher Wetterdienst über Bright Sky.</p>\n'
        h += fuss("Andere Autobahnen", links(a), {"typ": "autobahn", "road": a})
        pfade.append(schreibe(out, f"autobahn/{a.lower()}/index.html", h))
    # Übersicht
    titel = "Stau auf deutschen Autobahnen aktuell"
    desc = "Aktuelle Staus, Sperrungen und Baustellen auf allen Autobahnen in Deutschland, dazu die häufigsten Staustellen und das Wetter."
    zeilen = []
    for a in reihen:
        n = sum(1 for m in (ab_jetzt or {}).get("meldungen", []) if m["road"] == a and m["art"] in ("stau", "stockend"))
        jam = f' <span class="rot">{n} {"Staus" if n > 1 else "Stau"}</span>' if n else ""
        zeilen.append(f'<li><a href="/autobahn/{a.lower()}/">{a}</a>{jam}</li>')
    h = kopf(titel, desc, f"{SITE}/autobahn/")
    h += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">{titel}</h1><p class="lead">{desc}</p><ul class="spalten">{"".join(zeilen)}</ul>\n'
    st = " · ".join(f'<a href="/stau/{s[1]}/">{e(s[0])}</a>' for s in liste_st if (ab_stadt or {}).get(s[1]))
    if st:
        h += f'<section><h2>Stau rund um deine Stadt</h2><p class="staedte">{st}</p></section>\n'
    h += fuss("Mehr", "")
    pfade.append(schreibe(out, "autobahn/index.html", h))
    return pfade


# ---- Stau je Stadt ("Stau Hamburg aktuell") ---------------------------------------------------------------------

TAGE = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]


def dauer(minuten):
    return f"{zahl(minuten)} Minuten" if minuten < 120 else f"{zahl(minuten / 60)} Stunden"


def stelle(p):
    """Name einer Staustelle; manche Meldungen heißen nur "Verkehrsmeldung", dann die Richtung."""
    t = (p.get("titel") or "").strip()
    if not t or t.lower() == "verkehrsmeldung":
        return f'{e(p["road"])} Richtung {e((p.get("richtung") or "").split("→")[-1].strip())}', ""
    return (e(t) if t.startswith(p["road"] + " ") else f'{e(p["road"])} {e(t)}'), e(p.get("richtung") or "")


def km(a, b):
    return math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * math.cos(math.radians(a[0])))


def staustaedte(out, liste_st, ab_jetzt, ab_stadt, sb, wetter):
    """Eine Seite je Stadt: Staus jetzt im Umkreis, wo und wann es dort am häufigsten staut (eigene Aufzeichnung), Baustellen."""
    pfade, fertig = [], []
    sbst = (sb or {}).get("staedte", {})
    for name, sl, la, lo in liste_st:
        d = (ab_stadt or {}).get(sl)
        if not d or not d.get("laeufe"):
            continue
        mitte, um, takt = (la, lo), d.get("umkreis", 40), d.get("takt", 5)
        jetzt = [m for m in (ab_jetzt or {}).get("meldungen", []) if m["art"] in ("stau", "stockend", "gesperrt") and any(km(mitte, q) <= um for q in m["g"])]
        jetzt.sort(key=lambda m: (m["art"] != "gesperrt", -(m.get("verlust") or 0)))
        sp = sorted(d.get("schwerpunkte", []), key=lambda p: -p["n"])
        roads = sorted({p["road"] for p in sp} | {b["road"] for b in d.get("baustellen", [])} | {m["road"] for m in jetzt},
                       key=lambda r: (not re.fullmatch(r"A\d+", r), int(re.sub(r"\D", "", r) or 0)))
        url = f"{SITE}/stau/{sl}/"
        ar = [r for r in roads if re.fullmatch(r"A\d+", r)]
        rl = ", ".join(ar[:5]) + (" und weiteren" if len(ar) > 5 else "")
        titel = f"Stau {name} aktuell: Autobahn rund um {name} heute"
        desc = (f"Stau in und um {name} jetzt: Staus und Sperrungen{f' auf {rl}' if rl else ''}, "
                f"dazu wo und wann es am häufigsten staut. Alle 5 Minuten aktuell.")
        h = kopf(titel, desc, url, {"@context": "https://schema.org", "@type": "WebPage", "name": titel, "url": url, "description": desc,
                                    "inLanguage": "de", "about": {"@type": "City", "name": name}})
        h += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">Stau in und um {e(name)} aktuell</h1>\n'
        h += f'<p class="sub">Autobahnen im Umkreis von {um} km: Staus, Sperrungen, Baustellen und die häufigsten Staustellen</p>\n'
        # jetzt (beim Bauen), seiten.js lädt alle 2 Minuten nach
        art = {"stau": "Stau", "stockend": "stockend", "gesperrt": "gesperrt"}
        if jetzt:
            li = "".join(f'<li><b>{stelle(m)[0]}</b><br>{e(m.get("richtung") or "")} · {art[m["art"]]}'
                         f'{f", +{m["verlust"]} min" if m.get("verlust") else ""}</li>' for m in jetzt[:15])
            n = sum(1 for m in jetzt if m["art"] != "gesperrt")
            jtxt = f'<p class="lead">Gerade {n} {"Stau" if n == 1 else "Staus"} oder stockender Verkehr rund um {e(name)}.</p><ul class="liste">{li}</ul>'
        else:
            jtxt = f'<p class="lead">Gerade kein gemeldeter Stau auf den Autobahnen rund um {e(name)}.</p>'
        h += f'<section class="live" id="jetzt" aria-live="polite"><h2>Stau rund um {e(name)} jetzt</h2>{jtxt}</section>\n'
        wz = wetterzeile(wetter, [(name, sl)])
        if wz:
            h += f'<section id="wetter"><h2>Wetter in {e(name)} jetzt</h2>{wz}</section>\n'
        if sp:
            li = []
            for p in sp[:10]:
                std = max(range(24), key=lambda i: p["h"][i]) if any(p.get("h") or []) else None
                tag = max(range(7), key=lambda i: p["wt"][i]) if any(p.get("wt") or []) else None
                kopf_, ri = stelle(p)
                li.append(f'<li><b>{kopf_}</b><br>{ri + " · " if ri else ""}{dauer(p["n"] * takt)} Stau oder stockend'
                          f'{f", meist {std}–{std + 1} Uhr" if std is not None else ""}{f", vor allem {TAGE[tag].lower()}s" if tag is not None else ""}'
                          f'{f", im Schnitt +{zahl(p["v"])} min" if p.get("v") else ""}</li>')
            h += (f'<section id="haeufig"><h2>Wo es rund um {e(name)} am häufigsten staut</h2>'
                  f'<p class="mute">Alle {takt} Minuten aufgezeichnet seit {datum(d["seit"])}, Autobahnen im Umkreis von {um} km.</p>'
                  f'<ol class="liste">{"".join(li)}</ol></section>\n')
            # wann: Stunden und Wochentage über alle Staustellen
            hs = [sum((p.get("h") or [0] * 24)[i] for p in sp) for i in range(24)]
            ws = [sum((p.get("wt") or [0] * 7)[i] for p in sp) for i in range(7)]
            if sum(hs) >= 50:
                top = max(range(24), key=lambda i: hs[i])
                ruhig = [i for i in range(6, 21) if hs[i] <= max(hs) * .25]
                ws_top, ws_min = max(range(7), key=lambda i: ws[i]), min(range(7), key=lambda i: ws[i])
                balken = "".join(f'<i style="height:{max(2, round(v / max(hs) * 48))}px" title="{i}–{i + 1} Uhr"></i>' for i, v in enumerate(hs))
                h += (f'<section id="wann"><h2>Wann ist rund um {e(name)} am meisten Stau?</h2>'
                      f'<p>Am häufigsten staut es <b>zwischen {top} und {top + 1} Uhr</b>, an Wochentagen meist am <b>{TAGE[ws_top]}</b>, am wenigsten am {TAGE[ws_min]}.'
                      f'{f" Tagsüber am ruhigsten ist es meist zwischen {ruhig[0]} und {ruhig[0] + 1} Uhr." if ruhig else ""}</p>'
                      f'<div class="stunden" aria-hidden="true">{balken}</div><p class="mute stunden-ax"><span>0 Uhr</span><span>12 Uhr</span><span>23 Uhr</span></p></section>\n')
            lw = d.get("wx_laeufe") or [0, 0, 0, 0]
            if lw[0] >= 72 and lw[1] >= 72:
                wsum = [sum((p.get("w") or [0, 0, 0, 0])[k] for p in sp) for k in range(4)]
                a_, b_ = wsum[0] / lw[0], wsum[1] / lw[1]
                if a_ > 0:
                    f_ = b_ / a_
                    satz = (f"Bei Regen staut es rund um {e(name)} etwa <b>{zahl(f_, 1)}-mal so oft</b> wie bei trockenem Wetter." if f_ >= 1.15
                            else f"Bei Regen staut es rund um {e(name)} etwa genauso oft wie bei trockenem Wetter." if f_ > .87
                            else f"Bei Regen staut es rund um {e(name)} sogar seltener als bei trockenem Wetter, vermutlich fahren dann weniger Leute.")
                    h += f'<p>{satz} <span class="mute">Verglichen wird, wie viele Minuten je Stunde Regen und je Stunde Trockenheit gestaut wurde.</span></p>\n'
        bau = sorted(d.get("baustellen", []), key=lambda b: (not b.get("voll"), b.get("bis") or "9999"))
        if bau:
            li = "".join(f'<li><b>{stelle(b)[0]}</b><br>{e(b["richtung"])}{" · <b>Vollsperrung</b>" if b.get("voll") else ""}'
                         f'{f" · bis {datum(b["bis"])}" if b.get("bis") else ""}{f" · {zahl(b["km"], 1)} km" if b.get("km") else ""}</li>' for b in bau[:20])
            h += (f'<section id="baustellen"><h2>Autobahn-Baustellen rund um {e(name)}</h2>'
                  f'<p class="mute">{d.get("baustellen_n", len(bau))} Baustellen im Umkreis von {um} km{", die ersten 20" if len(bau) > 20 else ""}.</p><ul class="liste">{li}</ul></section>\n')
        if sl in sbst:
            n = len(sbst[sl].get("baustellen", []))
            h += f'<p>In der Stadt selbst gibt es heute <a href="/baustellen/{sl}/">{zahl(n)} Baustellen und Sperrungen in {e(name)}</a>.</p>\n'
        ab_links = " · ".join(f'<a href="/autobahn/{r.lower()}/">{r}</a>' for r in roads if re.fullmatch(r"A\d+", r))
        if ab_links:
            h += f'<section><h2>Autobahnen rund um {e(name)}</h2><p class="staedte">{ab_links}</p></section>\n'
        h += (f'<p class="cta"><a href="/karte.html">Staus auf der Live-Karte</a> <a href="/stadt/{slug_stadt(name)}/">Bus und Bahn in {e(name)}</a>'
              f' <a href="/wetter/{slug_stadt(name)}/">Verspätungen bei Schnee in {e(name)}</a></p>\n')
        h += f'<p class="mute quelle">Quelle: {e(d.get("quelle") or "Autobahn GmbH des Bundes")}, aufgezeichnet von Staucast. Wetter: Deutscher Wetterdienst über Bright Sky.</p>\n'
        fertig.append((name, sl, h, len(jetzt)))
    links = lambda jetzt: " · ".join(f'<a href="/stau/{s}/"{" aria-current=page" if s == jetzt else ""}>Stau {e(n)}</a>' for n, s, _, _ in fertig)
    for name, sl, h, _ in fertig:
        h += fuss("Stau in anderen Städten", links(sl), {"typ": "stau", "name": name, "c": [x for x in liste_st if x[1] == sl][0][2:4],
                                                          "r": (ab_stadt[sl] or {}).get("umkreis", 40)})
        pfade.append(schreibe(out, f"stau/{sl}/index.html", h))
    if fertig:
        titel = "Stau in deutschen Städten aktuell"
        desc = f"Aktuelle Staus und Sperrungen rund um {len(fertig)} Städte, von Berlin, Hamburg und München bis Freiburg, dazu die häufigsten Staustellen und Stauzeiten."
        h = kopf(titel, desc, f"{SITE}/stau/")
        zeilen = "".join(f'<li><a href="/stau/{sl}/">Stau {e(n)}</a>{f" <span class=rot>{k} jetzt</span>" if k else ""}</li>' for n, sl, _, k in fertig)
        h += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">{titel}</h1><p class="lead">{desc}</p><ul class="spalten">{zeilen}</ul>\n'
        h += '<p class="cta"><a href="/autobahn/">Stau je Autobahn</a> <a href="/karte.html">Live-Karte</a></p>\n'
        h += fuss("Mehr", "")
        pfade.append(schreibe(out, "stau/index.html", h))
    return pfade


def wxsatz(a, sp):
    """Staut es bei Regen mehr? Nur wenn für trocken und das andere Wetter je mindestens 72 Läufe (6 Stunden) da sind."""
    for k, name in ((1, "Regen"), (2, "Schnee oder Glätte")):
        st = {}
        for p in sp:
            st.setdefault(p["_stadt"], (p["_lw"], []))[1].append(p)
        lt = sum(lw[0] for lw, _ in st.values())
        lk = sum(lw[k] for lw, _ in st.values())
        if lt < 72 * len(st) or lk < 72 * len(st):
            continue
        rt = sum(p["w"][0] for _, ps in st.values() for p in ps) / lt
        rk = sum(p["w"][k] for _, ps in st.values() for p in ps) / lk
        if rt > 0 and rk / rt >= 1.15:
            return f'<p>Bei {name} staut es an diesen Stellen der {a} <b>{zahl(rk / rt, 1)}-mal so oft</b> wie bei trockenem Wetter.</p>'
    return '<p class="mute">Wie stark Regen und Schnee den Verkehr hier bremsen, zeigen wir, sobald genug Stunden mit jedem Wetter aufgezeichnet sind.</p>'


# ---- Baustellen je Stadt ------------------------------------------------------------------------------------------

def baustellen(out, liste_st, sb, wetter, ab_stadt):
    namen = {s[1]: s[0] for s in liste_st}
    st = (sb or {}).get("staedte", {})
    reihen = sorted(st, key=lambda s: namen.get(s, s))
    links = lambda jetzt: " · ".join(f'<a href="/baustellen/{s}/"{" aria-current=page" if s == jetzt else ""}>{e(namen.get(s, s))}</a>' for s in reihen)
    pfade = []
    for sl in reihen:
        d = st[sl]
        name = namen.get(sl, d.get("name", sl))
        bs = d["baustellen"]
        voll = [b for b in bs if b.get("voll")]
        url = f"{SITE}/baustellen/{sl}/"
        titel = f"Baustellen in {name} aktuell: Sperrungen heute"
        desc = (f"{len(bs)} Baustellen und Sperrungen in {name} heute, davon {len(voll)} Vollsperrungen: Straße, Abschnitt und Dauer, "
                f"dazu Baustellen auf den Autobahnen rund um {name} und das Wetter.")
        h = kopf(titel, desc, url, {"@context": "https://schema.org", "@type": "WebPage", "name": titel, "url": url, "description": desc, "inLanguage": "de",
                                    "about": {"@type": "City", "name": name}})
        h += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">Baustellen in {e(name)} heute</h1>\n'
        h += f'<p class="sub">Sperrungen und Einschränkungen auf den Straßen der Stadt, Stand {datum(d["stand"])}</p>\n'
        h += (f'<p class="lead">In {e(name)} gelten heute <b>{zahl(len(bs))} Baustellen</b>'
              f'{f", davon <b>{len(voll)} mit Vollsperrung</b>" if voll else ""}. Auf der <a href="/karte.html">Live-Karte</a> siehst du sie zusammen mit Bussen, Bahnen und Staus.</p>\n')
        wz = wetterzeile(wetter, [(name, sl)])
        if wz:
            h += f'<section id="wetter"><h2>Wetter in {e(name)} jetzt</h2>{wz}</section>\n'

        def li(b):
            bis = f" · bis {datum(b['bis'])}" if b.get("bis") else (f" · bis {e(b['bis_text'])}" if b.get("bis_text") else "")
            was = f'<br><span class="mute">{e(b["was"])}</span>' if b.get("was") and b["was"] != b["titel"] else ""
            return f'<li><b>{e(b["titel"])}</b>{f" · {e(b["ort"])}" if b.get("ort") else ""}{bis}{was}</li>'
        if voll:
            h += f'<section><h2>Vollsperrungen in {e(name)}</h2><ul class="liste">{"".join(li(b) for b in voll[:60])}</ul></section>\n'
        rest = [b for b in bs if not b.get("voll")]
        if rest:
            h += (f'<section><h2>Weitere Baustellen und Einschränkungen</h2><ul class="liste">{"".join(li(b) for b in rest[:120])}</ul>'
                  f'{f"<p class=mute>und {len(rest) - 120} weitere, alle auf der <a href=/karte.html>Live-Karte</a>.</p>" if len(rest) > 120 else ""}</section>\n')
        ab = (ab_stadt or {}).get(sl)
        if ab and ab.get("baustellen"):
            rs = {}
            for b in ab["baustellen"]:
                rs[b["road"]] = rs.get(b["road"], 0) + 1
            lk = " · ".join(f'<a href="/autobahn/{r.lower()}/">{r}</a> ({n})' for r, n in sorted(rs.items(), key=lambda x: -x[1]))
            h += f'<section><h2>Autobahn-Baustellen rund um {e(name)}</h2><p>{ab.get("baustellen_n", len(ab["baustellen"]))} Baustellen im Umkreis von 40 km: {lk}</p></section>\n'
        h += f'<p class="cta"><a href="/stadt/{slug_stadt(name)}/">Bus, Bahn und Wetter in {e(name)}</a></p>\n'
        h += f'<p class="mute quelle">Quelle: {e(d["quelle"])}, Lizenz {e(d["lizenz"])}. Ohne Gewähr, maßgeblich ist die Beschilderung vor Ort.</p>\n'
        h += fuss("Baustellen in anderen Städten", links(sl))
        pfade.append(schreibe(out, f"baustellen/{sl}/index.html", h))
    titel = "Baustellen in deutschen Städten aktuell"
    desc = "Baustellen und Sperrungen heute in Berlin, München, Frankfurt, Leipzig, Köln und weiteren Städten, aus den offenen Daten der Städte."
    h = kopf(titel, desc, f"{SITE}/baustellen/")
    zeilen = "".join(f'<li><a href="/baustellen/{s}/">{e(namen.get(s, s))}</a> <span class="mute">{zahl(len(st[s]["baustellen"]))}</span></li>' for s in reihen)
    h += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">{titel}</h1><p class="lead">{desc}</p><ul class="spalten">{zeilen}</ul>\n'
    h += fuss("Mehr", "")
    pfade.append(schreibe(out, "baustellen/index.html", h))
    return pfade


# ---- Hamburger Linien ---------------------------------------------------------------------------------------------

ART = {"U": "U-Bahn", "S": "S-Bahn", "M": "MetroBus", "X": "XpressBus", "B": "Bus", "N": "Nachtbus", "F": "Fähre", "R": "Regionalbahn"}
TB = {"frueh": "morgens (6–9 Uhr)", "tag": "tagsüber (9–15 Uhr)", "abend": "im Feierabendverkehr (15–19 Uhr)", "nacht": "abends und nachts"}


def linien(out, hm, wetter):
    if not hm:
        return []
    cells = hm["cells"]
    sm = lambda arr, f: sum(v for i, v in enumerate(arr) if i < len(cells) and f(cells[i]))

    def stat(l, f):
        n = sm(l["n"], f)
        return (n, sm(l["x"], f) / n * 100, sm(l["d"], f) / n / 60) if n else (0, None, None)
    ls = []
    for l in hm["lines"]:
        n, late, d = stat(l, lambda c: True)
        if n >= (40 if l["k"] in "USF" else 200):
            ls.append((l, n, late, d))
    def sl(l):
        return re.sub(r"[^a-z0-9]+", "-", l["l"].lower()).strip("-")
    reihen = sorted(ls, key=lambda x: ("USMXRFBN".index(x[0]["k"]) if x[0]["k"] in "USMXRFBN" else 9, int(re.sub(r"\D", "", x[0]["l"]) or 0), x[0]["l"]))
    alle = [x for x in ls]
    rang = {id(x[0]): i + 1 for i, x in enumerate(sorted(alle, key=lambda x: x[2]))}
    zr = f"{datum(hm['range'][0])} bis {datum(hm['range'][1])}"
    links = lambda jetzt: " · ".join(f'<a href="/linie/{sl(x[0])}/"{" aria-current=page" if x[0] is jetzt else ""}>{e(x[0]["l"])}</a>' for x in reihen)
    hhw = wetterzeile(wetter, [("Hamburg", "hamburg")])
    pfade = []
    for l, n, late, d in reihen:
        art = ART.get(l["k"], "Linie")
        nm = l["l"] if l["k"] in "US" or l["l"].startswith(("X", "M")) else f"{art} {l['l']}"
        # der MetroBus 5 / der Bus 25 / der X22, aber die U3 / die S1 / die Fähre 62
        er = l["k"] in "MXBN" or l["l"].startswith("X")
        dn, dg, pr = ("der", "des", "er") if er else ("die", "der", "sie")
        url = f"{SITE}/linie/{sl(l)}/"
        titel = f"{nm} Hamburg: Verspätung heute und Pünktlichkeit"
        desc = (f"Ist {dn} {nm} in Hamburg pünktlich? {zahl(late)} % der Abfahrten sind 3 Minuten oder mehr zu spät. "
                f"Vergleich bei Regen und Trockenheit und nach Tageszeit.")
        h = kopf(titel, desc, url, {"@context": "https://schema.org", "@type": "WebPage", "name": titel, "url": url, "description": desc, "inLanguage": "de"})
        h += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">{e(nm)} in Hamburg: Wie pünktlich ist {pr}?</h1>\n'
        h += f'<p class="sub">{e(art)} · {zahl(n)} Abfahrten gemessen, {e(zr)}</p>\n'
        h += (f'<p class="lead"><b>{zahl(late)} %</b> der Abfahrten {dg} {e(nm)} waren mindestens 3 Minuten zu spät, im Schnitt '
              f'{"+" if d >= 0 else "−"}{zahl(abs(d), 1)} Minuten. Unter {len(alle)} gemessenen Linien in Hamburg liegt {pr} bei der Pünktlichkeit auf Platz {rang[id(l)]}.</p>\n')
        # Wetter
        reihe = []
        for w in WXN:
            nw, lw, dw = stat(l, lambda c, w=w: c[0] == w)
            if nw >= 20:
                reihe.append((w, nw, lw, dw))
        if reihe:
            tr = next((x for x in reihe if x[0] == "trocken"), None)
            rows = "".join(f'<tr><th scope=row>{ {"trocken": "☀️ Trocken", "nass": "🌧️ Regen", "schnee": "❄️ Schnee", "hitze": "🔥 Hitze"}[w]}</th>'
                           f'<td class="n">{zahl(lw)} %</td><td class="n">{"+" if dw >= 0 else "−"}{zahl(abs(dw), 1)} min</td><td class="n">{zahl(nw)}</td></tr>'
                           for w, nw, lw, dw in reihe)
            satz = ""
            na = next((x for x in reihe if x[0] == "nass"), None)
            if tr and na:
                diff = na[2] - tr[2]
                satz = (f'<p>Bei Regen ist {dn} {e(nm)} {"unpünktlicher" if diff > 1 else "pünktlicher" if diff < -1 else "etwa genauso pünktlich"}: '
                        f'{zahl(na[2])} % zu spät gegen {zahl(tr[2])} % bei trockenem Wetter.</p>')
            h += (f'<section id="wetter"><h2>Pünktlichkeit {dg} {e(nm)} nach Wetter</h2>{satz}<table><thead><tr><th></th><th class="n">zu spät</th>'
                  f'<th class="n">im Schnitt</th><th class="n">Abfahrten</th></tr></thead><tbody>{rows}</tbody></table>'
                  f'{f"<h3>Wetter in Hamburg jetzt</h3>{hhw}" if hhw else ""}</section>\n')
        rz = []
        for tb, tn in TB.items():
            nt, lt, dt_ = stat(l, lambda c, tb=tb: c[1] == tb)
            if nt >= 20:
                rz.append(f'<li>{e(tn)}: <b>{zahl(lt)} %</b> zu spät ({zahl(nt)} Abfahrten)</li>')
        if rz:
            h += f'<section><h2>Nach Tageszeit</h2><ul class="liste">{"".join(rz)}</ul></section>\n'
        h += (f'<p class="cta"><a href="/karte.html?linie={e(l["l"])}">{e(nm)} live auf der Karte</a> <a href="/heatmap.html">Wo Busse und Bahnen Zeit verlieren</a> '
              f'<a href="/rangliste.html">Rangliste aller Linien</a></p>\n')
        h += '<p class="mute quelle">Gemessen von Staucast aus Fahrplan und Echtzeitdaten (DELFI, über den eigenen Routing-Server), Wetter Deutscher Wetterdienst über Bright Sky.</p>\n'
        h += fuss("Andere Linien in Hamburg", links(l))
        pfade.append(schreibe(out, f"linie/{sl(l)}/index.html", h))
    titel = "Pünktlichkeit der Hamburger Linien: U-Bahn, S-Bahn und Busse"
    desc = "Wie pünktlich sind U-Bahn, S-Bahn, MetroBus und Busse in Hamburg? Verspätungen je Linie, bei Regen und trockenem Wetter."
    h = kopf(titel, desc, f"{SITE}/linie/")
    zeilen = "".join(f'<li><a href="/linie/{sl(l)}/">{e(l["l"])}</a> <span class="mute">{zahl(late)} %</span></li>' for l, n, late, d in reihen)
    h += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">{titel}</h1><p class="lead">{desc} Zahl = Anteil der Abfahrten mindestens 3 Minuten zu spät.</p><ul class="spalten">{zeilen}</ul>\n'
    h += fuss("Mehr", "")
    pfade.append(schreibe(out, "linie/index.html", h))
    return pfade


def start_daten(out, liste_st, ab_stadt):
    """Kleine Zusammenfassung für die Startseite: Züge (DB, seit 2024) und Autobahn-Staus je Wetter, je Stadt und Deutschland."""
    res = {"stand": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")}
    try:
        b = json.load(open(os.path.join(HERE, "data", "bahn.json"), encoding="utf-8"))
        def zuege(v):  # alle Zugarten zusammen, je Wetter [Anteil zu spät in %, Halte]
            o = {}
            for w in ("t", "n", "s", "w", "h"):
                s = [0, 0, 0]
                for a in ("F", "R", "S"):
                    x = (v.get(a) or {}).get(w)
                    if x:
                        s = [s[0] + x[0], s[1] + x[1], s[2] + x[2]]
                o[w] = [round(s[1] / (s[0] - s[2]) * 100, 1), s[0] - s[2]] if s[0] - s[2] >= 500 else None
            return o
        name2slug = {s[0]: s[1] for s in liste_st}
        res["zuege"] = {"monate": [b["monate"][0], b["monate"][-1]], "spaet_ab": b.get("spaet_ab", 6), "de": zuege(b["gesamt"]),
                        "staedte": {name2slug[k]: zuege(v["s"]) for k, v in b["orte"].items() if k in name2slug}}
    except Exception as x:
        print("Züge für Startseite:", x)
    ab = {}
    for sl, d in (ab_stadt or {}).items():
        if not d or not d.get("wx_laeufe"):
            continue
        lw = d["wx_laeufe"]
        w = [sum(p["w"][k] for p in d.get("schwerpunkte", [])) for k in range(4)]
        ab[sl] = {"seit": d.get("seit"), "laeufe": lw, "min_h": [round(w[k] * 60 / lw[k], 1) if lw[k] >= 72 else None for k in range(4)]}
    if ab:
        de = []
        for k in range(4):
            v = [x["min_h"][k] for x in ab.values() if x["min_h"][k] is not None]
            de.append(round(sum(v) / len(v), 1) if len(v) >= 5 else None)
        res["autobahn"] = {"de": {"min_h": de}, "staedte": ab, "seit": min((x["seit"] or "9") for x in ab.values())}
    os.makedirs(os.path.join(out, "data"), exist_ok=True)
    with open(os.path.join(out, "data", "start.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
    return res


# ---- Schlechtwetter-Seiten je Stadt: "Bahn bei Schnee in Köln" ---------------------------------------------------
WXN = [("trocken", "☀️ Trocken", "trockenem Wetter"), ("nass", "🌧️ Regen", "Regen"), ("schnee", "❄️ Schnee, Glätte", "Schnee oder Glätte"),
       ("sturm", "🌪️ Sturm", "Sturm"), ("hitze", "🔥 Hitze", "Hitze")]


def wetterseiten(out, liste_st, sd, wetter):
    try:
        uw = json.load(open(os.path.join(HERE, "unfall-wetter.json"), encoding="utf-8"))["staedte"]
    except Exception:
        uw = {}
    zg = ((sd or {}).get("zuege") or {}).get("staedte", {})
    ab = ((sd or {}).get("autobahn") or {}).get("staedte", {})
    stand = dt.datetime.now(dt.timezone(dt.timedelta(hours=1))).strftime("%d.%m.%Y, %H:%M Uhr")
    links = lambda jetzt: " · ".join(f'<a href="/wetter/{s[1]}/"{" aria-current=page" if s[1] == jetzt else ""}>{e(s[0])}</a>' for s in sorted(liste_st))
    pfade = []
    for name, sl, *_ in liste_st:
        w = (wetter or {}).get(sl) or {}
        bus = {}
        for i, k in enumerate(["trocken", "nass", "schnee", "hitze"]):
            x = (w.get("wx") or [None] * 4)[i]
            if x and x[0] >= 300:
                bus[k] = round(100 * x[1] / x[0])
        z = {k: (zg.get(sl) or {}).get(c) for k, c in zip(["trocken", "nass", "schnee", "sturm", "hitze"], "tnswh")}
        z = {k: round(v[0]) for k, v in z.items() if v}
        a = {k: (ab.get(sl) or {}).get("min_h", [None] * 4)[i] for i, k in enumerate(["trocken", "nass", "schnee", "hitze"])}
        a = {k: v for k, v in a.items() if v is not None}
        uv = uw.get(sl)
        if not (bus or z):
            continue
        fragen = []
        if z.get("schnee") and z.get("trocken"):
            fragen.append((f"Ist die Bahn in {name} bei Schnee unpünktlicher?",
                           f"Ja. Bei Schnee oder Glätte kommen in {name} {z['schnee']} % der Züge mindestens 6 Minuten zu spät, bei trockenem Wetter {z['trocken']} %. "
                           f"Ausgewertet sind alle Halte von Fern- und Regionalzügen seit Juli 2024."))
        if z.get("sturm") and z.get("trocken"):
            fragen.append((f"Fahren die Züge in {name} bei Sturm?",
                           f"Meist ja, aber deutlich unpünktlicher: Bei Sturm sind {z['sturm']} % der Züge in {name} mindestens 6 Minuten zu spät, bei trockenem Wetter {z['trocken']} %."))
        if bus.get("nass") and bus.get("trocken"):
            fragen.append((f"Sind Busse und Bahnen in {name} bei Regen später?",
                           f"Bei Regen fahren in {name} {bus['nass']} % der Busse, Straßenbahnen, U- und S-Bahnen mindestens 3 Minuten zu spät, bei trockenem Wetter {bus['trocken']} %."))
        if uv and uv["winter"][2]:
            fragen.append((f"Wie viele Unfälle passieren in {name} bei Glätte?",
                           f"Im Winter passiert in {name} {jeder(sum(uv['winter']), uv['winter'][2])} Unfall mit Verletzten auf glatter Straße, übers Jahr {jeder(sum(uv['n']), uv['n'][1])} auf nasser. "
                           f"Grundlage sind alle Unfälle im Unfallatlas der Statistischen Ämter von {uv['jahre'][0]} bis {uv['jahre'][1]}."))
        if a.get("nass") and a.get("trocken"):
            fragen.append((f"Gibt es bei Regen mehr Stau rund um {name}?",
                           f"Auf den Autobahnen im Umkreis von 40 km um {name} misst Staucast bei Regen {zahl(a['nass'])} Minuten Stau je Stunde, bei trockenem Wetter {zahl(a['trocken'])} Minuten. Diese Messung läuft erst seit Dezember 2026."))
        url = f"{SITE}/wetter/{sl}/"
        titel = f"Bahn, Bus und Stau bei Schnee und Regen in {name}"
        desc = (f"So viel später sind Züge, Busse und Bahnen in {name} bei Regen, Schnee, Sturm und Hitze, und wie viel mehr Unfälle es bei Glätte gibt. "
                f"Mit dem Wetter jetzt.")
        ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": aw}} for q, aw in fragen]} if fragen else None
        x = kopf(titel, desc, url, ld)
        x += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">{e(name)}: Verspätungen bei Regen, Schnee und Sturm</h1>\n'
        x += f'<p class="sub">Erfahrungswerte aus Staucast-Messungen und offenen Daten, Stand {stand}</p>\n'
        jw = w.get("jetzt")
        if jw and jw != "trocken":
            wo = dict((k, t3) for k, _, t3 in WXN)[jw]
            teile = []
            if z.get(jw):
                teile.append(f"{z[jw]} % der Züge")
            if bus.get(jw):
                teile.append(f"{bus[jw]} % der Busse und Bahnen")
            if teile:
                x += f'<p class="lead">Gerade in {e(name)}: <b>{e(wo)}</b>. Erfahrungsgemäß sind dann {" und ".join(teile)} zu spät.</p>\n'
        wz = wetterzeile(wetter, [(name, sl)])
        if wz:
            x += f'<section id="wetter"><h2>Wetter in {e(name)} jetzt</h2>{wz}</section>\n'
        zeilen = ""
        for k, label, _ in WXN:
            zeilen += (f'<tr{" class=an" if k == jw else ""}><th>{label}</th><td>{f"{bus[k]} %" if k in bus else "–"}</td><td>{f"{z[k]} %" if k in z else "–"}</td>'
                       f'<td>{f"{zahl(a[k])} min" if k in a else "–"}</td></tr>')
        x += ('<section><h2>So wirkt das Wetter</h2><div class="tabwrap"><table class="tab"><thead><tr><th>Wetter</th><th>Bus und Bahn zu spät (ab 3 min)</th>'
              '<th>Züge zu spät (ab 6 min)</th><th>Autobahn: Stau je Stunde</th></tr></thead>'
              f'<tbody>{zeilen}</tbody></table></div><p class="mute">„–“ heißt: zu wenig Daten für dieses Wetter.</p></section>\n')
        if fragen:
            x += '<section><h2>Häufige Fragen</h2>' + "".join(f'<h3>{e(q)}</h3><p>{e(aw)}</p>' for q, aw in fragen) + '</section>\n'
        x += (f'<p class="cta"><a href="/?ort={sl}">Vorhersage und Verspätungen in {e(name)}</a> <a href="/route.html">Strecke mit Wetter prüfen</a>'
              f'{f" <a href=/unfaelle/{sl}/>Unfälle bei Glätte</a>" if uv else ""}</p>\n')
        x += fuss("Wetter und Verspätungen in anderen Städten", links(sl))
        pfade.append(schreibe(out, f"wetter/{sl}/index.html", x))
    titel = "Bahn und Bus bei Schnee, Regen und Sturm: Verspätungen in 40 Städten"
    desc = "Wie viel später Züge, Busse und Bahnen bei schlechtem Wetter sind, für 40 deutsche Städte, mit dem Wetter jetzt."
    x = kopf(titel, desc, f"{SITE}/wetter/")
    x += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">Verspätungen bei Schnee, Regen und Sturm</h1><p class="lead">{desc}</p><p class="staedte">{links(None)}</p>\n'
    x += fuss("Mehr", "")
    pfade.append(schreibe(out, "wetter/index.html", x))
    return pfade


# ---- Unfälle und Wetter -------------------------------------------------------------------------------------------
ZU = ["Trocken", "Nass", "Glatt"]
ZUI = ["☀️", "🌧️", "❄️"]


def jeder(gesamt, teil):
    if not teil:
        return "kein"
    x = gesamt / teil
    return "fast jeder" if x < 1.5 else f"jeder {zahl(x)}."


def unfaelle(out, liste_st, wetter):
    try:
        uw = json.load(open(os.path.join(HERE, "unfall-wetter.json"), encoding="utf-8"))
    except Exception as x:
        print("unfall-wetter.json fehlt:", x)
        return []
    namen = {s[1]: s[0] for s in liste_st}
    st = uw["staedte"]
    reihen = sorted(st, key=lambda s: namen.get(s, st[s]["name"]))
    links = lambda jetzt: " · ".join(f'<a href="/unfaelle/{s}/"{" aria-current=page" if s == jetzt else ""}>{e(namen.get(s, st[s]["name"]))}</a>' for s in reihen)
    quelle = f'<p class="mute quelle">Quellen: {e(uw["quelle"])}. Stand {datum(uw["stand"])}.</p>\n'
    methode = ('<details class="methode"><summary>So ist das gezählt</summary><p>Gezählt sind alle Unfälle mit Verletzten im Unfallatlas der Statistischen Ämter, '
               'in den Städten im Umkreis von etwa 12 km um den Hauptbahnhof. Den Straßenzustand (trocken, nass oder feucht, winterglatt) trägt die Polizei bei jedem Unfall ein. '
               '„Schwer“ heißt: mindestens eine Person schwer verletzt oder getötet. Winter sind Dezember, Januar und Februar. '
               'Die Stunden mit nassem oder glattem Wetter sind eine Schätzung aus dem stündlichen Wetter des Deutschen Wetterdienstes '
               '(Niederschlag in den letzten 2 Stunden; bei höchstens 1 °C oder Schnee in den letzten 6 Stunden gilt es als glatt).</p></details>\n')
    pfade = []
    for sl in reihen:
        d = st[sl]
        name = namen.get(sl, d["name"])
        n, sw, w, mon = d["n"], d["schwer"], d["winter"], d["monat"]
        j0, j1 = d["jahre"]
        url = f"{SITE}/unfaelle/{sl}/"
        titel = f"Unfälle bei Glätte und Regen in {name}"
        desc = (f"Im Winter passiert in {name} {jeder(sum(w), w[2])} Unfall auf glatter Straße, übers Jahr {jeder(sum(n), n[1])} auf nasser. "
                f"{zahl(sum(n))} Unfälle mit Verletzten {j0} bis {j1} nach Straßenzustand und Monat.")
        x = kopf(titel, desc, url, {"@context": "https://schema.org", "@type": "Dataset", "name": titel, "url": url, "description": desc, "inLanguage": "de",
                                    "temporalCoverage": f"{j0}/{j1}", "spatialCoverage": {"@type": "City", "name": name},
                                    "license": "https://www.govdata.de/dl-de/by-2-0", "creator": {"@type": "Organization", "name": "Staucast"}})
        x += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">Unfälle bei Glätte und Regen in {e(name)}</h1>\n'
        x += f'<p class="sub">{zahl(sum(n))} Unfälle mit Verletzten von {j0} bis {j1}, nach Straßenzustand</p>\n'
        x += (f'<p class="lead">Im Winter passiert in {e(name)} <b>{jeder(sum(w), w[2])} Unfall auf glatter Straße</b>. '
              f'Übers Jahr ist es <b>{jeder(sum(n), n[1])} Unfall auf nasser Straße</b>. Glatt ist es in {e(name)} geschätzt rund '
              f'{zahl(d["glatt_stunden_jahr"])} Stunden im Jahr, nass rund {zahl(d["nass_stunden_jahr"])} Stunden.</p>\n')
        wz = wetterzeile(wetter, [(name, sl)])
        if wz:
            x += f'<section id="wetter"><h2>Wetter in {e(name)} jetzt</h2>{wz}</section>\n'
        ges = sum(n)
        zeilen = "".join(
            f'<tr><th>{ZUI[i]} {ZU[i]}</th><td><span class="balken"><i style="width:{max(2, 100 * n[i] / ges):.0f}%"></i></span> <b>{zahl(100 * n[i] / ges, 1)} %</b></td>'
            f'<td>{zahl(n[i])}</td><td>{zahl(100 * sw[i] / n[i]) if n[i] else "–"} %</td></tr>' for i in range(3))
        x += ('<section><h2>Unfälle nach Straßenzustand</h2><div class="tabwrap"><table class="tab"><thead><tr><th>Straße</th><th>Anteil</th>'
              f'<th>Unfälle</th><th>davon schwer</th></tr></thead><tbody>{zeilen}</tbody></table></div></section>\n')
        mz = "".join(f'<tr><th>{MONATE[m]}</th><td>{zahl(sum(mon[m]))}</td><td>{zahl(100 * mon[m][1] / sum(mon[m])) if sum(mon[m]) else "–"} %</td>'
                     f'<td>{zahl(100 * mon[m][2] / sum(mon[m]), 1) if sum(mon[m]) else "–"} %</td></tr>' for m in range(12))
        x += ('<section><h2>Monat für Monat</h2><div class="tabwrap"><table class="tab"><thead><tr><th>Monat</th><th>Unfälle</th><th>davon nass</th>'
              f'<th>davon glatt</th></tr></thead><tbody>{mz}</tbody></table></div></section>\n')
        x += methode
        x += (f'<p class="cta"><a href="/?ort={sl}">Verspätungen und Wetter in {e(name)}</a> <a href="/wetter/{sl}/">Bahn und Bus bei Schnee in {e(name)}</a></p>\n')
        x += quelle + fuss("Unfälle in anderen Städten", links(sl))
        pfade.append(schreibe(out, f"unfaelle/{sl}/index.html", x))
    de = uw["de"]
    nd, td, sd = de["n"], de["tot"], de["schwer"]
    titel = "Unfälle bei Glätte und Regen in Deutschland"
    desc = (f"{zahl(sum(nd))} Unfälle mit Verletzten {uw['jahre'][0]} bis {uw['jahre'][-1]}: {zahl(nd[1])} auf nasser Straße, {zahl(nd[2])} bei Glätte. "
            f"Dazu 40 Städte im Vergleich: Wo passiert im Winter jeder wievielte Unfall auf glatter Straße?")
    x = kopf(titel, desc, f"{SITE}/unfaelle/")
    x += f'<h1><img class="logo" src="/icon.svg" alt="" width="28" height="28">Unfälle bei Glätte und Regen</h1>\n'
    x += f'<p class="lead">{desc}</p>\n'
    ges = sum(nd)
    zeilen = "".join(f'<tr><th>{ZUI[i]} {ZU[i]}</th><td>{zahl(nd[i])}</td><td>{zahl(100 * nd[i] / ges, 1)} %</td><td>{zahl(100 * sd[i] / nd[i])} %</td>'
                     f'<td>{zahl(td[i])}</td></tr>' for i in range(3))
    x += (f'<section><h2>Ganz Deutschland, {uw["jahre"][0]} bis {uw["jahre"][-1]}</h2><div class="tabwrap"><table class="tab"><thead><tr><th>Straße</th>'
          f'<th>Unfälle</th><th>Anteil</th><th>davon schwer</th><th>Tote</th></tr></thead><tbody>{zeilen}</tbody></table></div>'
          '<p class="mute">Bei Glätte sind Unfälle seltener schwer: Es wird langsamer und vorsichtiger gefahren.</p></section>\n')
    q = lambda s: sum(st[s]["winter"]) / st[s]["winter"][2] if st[s]["winter"][2] else 999
    rh = sorted(reihen, key=q)
    zeilen = "".join(f'<tr><th><a href="/unfaelle/{s}/">{e(namen.get(s, st[s]["name"]))}</a></th><td>{jeder(sum(st[s]["winter"]), st[s]["winter"][2])}</td>'
                     f'<td>{jeder(sum(st[s]["n"]), st[s]["n"][1])}</td><td>{zahl(st[s]["glatt_stunden_jahr"])} h</td><td>{zahl(sum(st[s]["n"]))}</td></tr>' for s in rh)
    x += ('<section><h2>Die 40 Städte im Vergleich</h2><p class="mute">Sortiert nach Glätte im Winter. Glatte Stunden im Jahr: Schätzung aus dem Wetter.</p>'
          '<div class="tabwrap"><table class="tab"><thead><tr><th>Stadt</th><th>❄️ Im Winter auf glatter Straße</th><th>🌧️ Auf nasser Straße</th>'
          f'<th>Glatt im Jahr</th><th>Unfälle</th></tr></thead><tbody>{zeilen}</tbody></table></div></section>\n')
    x += methode + quelle + fuss("Mehr", "")
    pfade.append(schreibe(out, "unfaelle/index.html", x))
    return pfade


def schreibe(out, rel, text):
    p = os.path.join(out, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    return "/" + rel[: -len("index.html")]


def main():
    if sys.argv[1:] == ["--cache"]:  # nur Serverdaten holen und speichern (GitHub Action, vor "Datenstand sichern")
        for s_ in staedte():
            hole(f"autobahn-stadt/{s_[1]}.json")
        for n in ("autobahn.json", "rangliste.json", "stadtbaustellen.json"):
            hole(n)
        return
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    st = staedte()
    ab_jetzt = hole("autobahn.json")
    ab_stadt = {s[1]: hole(f"autobahn-stadt/{s[1]}.json") for s in st}
    rl = hole("rangliste.json") or {}
    wetter = rl.get("wetter")
    sb = hole("stadtbaustellen.json")
    try:
        hm = json.load(open(os.path.join(HERE, "data", "heatmap.json"), encoding="utf-8"))
    except Exception:
        hm = None
    pfade = []
    if any(ab_stadt.values()) or ab_jetzt:
        pfade += autobahnen(out, st, ab_jetzt, ab_stadt, wetter)
    if sb:
        pfade += baustellen(out, st, sb, wetter, ab_stadt)
    pfade += staustaedte(out, st, ab_jetzt, ab_stadt, sb, wetter)
    pfade += linien(out, hm, wetter)
    pfade += unfaelle(out, st, wetter)
    sd = start_daten(out, st, ab_stadt)
    pfade += wetterseiten(out, st, sd, wetter)
    sm = os.path.join(out, "sitemap.xml")
    if os.path.abspath(out) != HERE and os.path.exists(sm):
        t = open(sm, encoding="utf-8").read()
        neu = "".join(f"  <url><loc>{SITE}{p}</loc><changefreq>hourly</changefreq><priority>{'0.6' if p.count('/') <= 2 else '0.7'}</priority></url>\n"
                      for p in pfade if f"<loc>{SITE}{p}</loc>" not in t)
        t = t.replace("</urlset>", neu + "</urlset>")
        # Änderungsdatum für alle Seiten: die Zahlen darauf werden täglich neu berechnet
        heute = dt.datetime.now(dt.timezone.utc).astimezone(ZoneInfo("Europe/Berlin")).date().isoformat()
        t = re.sub(r"</loc>(?!<lastmod>)", f"</loc><lastmod>{heute}</lastmod>", t)
        open(sm, "w", encoding="utf-8", newline="\n").write(t)
    print(len(pfade), "Themenseiten:", sum(p.startswith("/autobahn/") for p in pfade), "Autobahn,",
          sum(p.startswith("/baustellen/") for p in pfade), "Baustellen,", sum(p.startswith("/stau/") for p in pfade), "Stau je Stadt,", sum(p.startswith("/linie/") for p in pfade), "Linien,", sum(p.startswith("/unfaelle/") for p in pfade), "Unfälle,", sum(p.startswith("/wetter/") for p in pfade), "Wetter")


if __name__ == "__main__":
    main()

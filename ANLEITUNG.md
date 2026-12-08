# Staucast auf GitHub bringen

Kosten: 0 €. GitHub sammelt die Daten alle 10 Minuten, wertet etwa stündlich aus und veröffentlicht die Seiten unter staucast.de.

## 1. Vor dem Hochladen: Impressum und Datenschutz ausfüllen

In `impressum.html` und `datenschutz.html` sind alle Stellen **gelb markiert**, die du ausfüllen musst (Name, Anschrift, E-Mail, Datum).
Danach das `<span class="fill">…</span>` um deine Angaben entfernen, damit nichts mehr gelb ist.
Beide Texte sind Entwürfe und keine Rechtsberatung.

## 2. Repository auf GitHub anlegen

1. Auf github.com anmelden (oder Konto anlegen).
2. Oben rechts **+ → New repository**.
3. Name: `staucast`, Sichtbarkeit: **Public** (nur dann sind Actions und Pages kostenlos).
4. **Nichts** ankreuzen (kein README, keine .gitignore, keine Lizenz) und **Create repository**.

## 3. Hochladen

Im Ordner `hamburg-live` in PowerShell. Erst die ausgefüllten Seiten aus Schritt 1 festhalten:

```powershell
git add -A
git commit -m "Impressum und Datenschutz ausgefüllt"
```

Dann hochladen (`DEINNAME` durch deinen GitHub-Namen ersetzen):

```powershell
git remote add origin https://github.com/DEINNAME/staucast.git
git push -u origin main daten
```

Beim ersten Push öffnet sich ein Anmeldefenster von GitHub.
Der Zweig `main` enthält die Seiten und Programme, der Zweig `daten` die bisher gesammelten Messungen.

## 4. GitHub Pages einschalten

Im Repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## 5. Ersten Lauf starten

**Actions → Staucast → Run workflow**. Nach 2–5 Minuten ist alles grün.
Danach läuft es von allein alle 10 Minuten (GitHub startet geplante Läufe manchmal etwas später).

## 6. Domain staucast.de verbinden

1. Im Repository: **Settings → Pages → Custom domain**: `staucast.de` eintragen, **Save**.
2. Beim Domain-Anbieter für **staucast.de** diese DNS-Einträge setzen (alte A-Einträge für `@` vorher löschen):

| Typ | Name | Wert |
|---|---|---|
| A | @ | 185.199.108.153 |
| A | @ | 185.199.109.153 |
| A | @ | 185.199.110.153 |
| A | @ | 185.199.111.153 |
| CNAME | www | DEINNAME.github.io |

3. Wenn GitHub den Haken „DNS check successful“ zeigt (kann bis zu ein paar Stunden dauern): **Enforce HTTPS** ankreuzen.
4. **staucast.com**: beim Domain-Anbieter eine Weiterleitung (Redirect, 301) auf `https://staucast.de` einrichten. Das bieten fast alle Anbieter in den Domain-Einstellungen an.

Empfehlenswert: In deinem GitHub-Konto unter **Settings → Pages** die Domain `staucast.de` zusätzlich **verifizieren**, damit sie niemand anderes auf GitHub benutzen kann.

## Gut zu wissen

- **Lokal weiterarbeiten:** `python serve.py` startet die Seiten wie bisher auf http://localhost:8765. Änderungen kommen mit `git add -A`, `git commit -m "…"` und `git push` online; GitHub veröffentlicht dann von selbst neu.
- **Daten:** liegen im Zweig `daten`, immer nur der neueste Stand, damit das Repository klein bleibt. Abgeschlossene Tage werden gepackt (`.jsonl.gz`).
- **Pause nach 60 Tagen:** Gibt es 60 Tage lang keine Änderung am Code, schaltet GitHub geplante Läufe ab und schickt eine E-Mail. Dann unter **Actions → Staucast** auf **Enable workflow** klicken.
- **Transitous:** Schreib den Betreibern kurz, dass Staucast ihre Schnittstelle nutzt (Kontakt auf transitous.org). Die Seite fragt pro Besucher und alle 10 Minuten im Sammler Daten ab.

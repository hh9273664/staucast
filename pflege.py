"""Packt abgeschlossene Tage: aus den Rundendateien "bus-2026-12-07~105012.jsonl" (GitHub) und den Tagesdateien
"bus-2026-12-07.jsonl" (lokaler Dauerbetrieb) wird je Tag eine gepackte Datei "bus-2026-12-07.jsonl.gz".
Der laufende Tag (UTC) bleibt unberührt. aggregate.py liest beides.

  python pflege.py
"""
import glob, gzip, os, re, datetime as dt
from collections import defaultdict

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
groups = defaultdict(list)
for p in glob.glob(os.path.join(DATA, "*.jsonl")):
    name = os.path.basename(p)
    m = re.match(r"^(.+-(\d{4}-\d{2}-\d{2}))(~\d+)?\.jsonl$", name)
    if m and m[2] < today:
        groups[m[1]].append(p)
for base, files in sorted(groups.items()):
    files.sort(key=lambda p: ("~" in p, p))  # erst die Tagesdatei, dann die Runden der Zeit nach
    with gzip.open(os.path.join(DATA, base + ".jsonl.gz"), "at", encoding="utf-8") as out:
        for p in files:
            with open(p, encoding="utf-8") as f:
                for line in f:
                    if line.strip():
                        out.write(line if line.endswith("\n") else line + "\n")
    for p in files:
        os.remove(p)
    print(f"{base}: {len(files)} Datei(en) gepackt")

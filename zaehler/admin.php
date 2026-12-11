<?php
// Verwaltung des Besuchszählers. Beim ersten Aufruf legst du mit dem Einrichtungscode aus geheim.php ein Passwort fest.
declare(strict_types=1);
require __DIR__ . '/lib.php';
// läuft auch mit einer älteren lib.php ohne Schwelle (dann wird die Zahl wie bisher immer gezeigt)
if (!defined('SCHWELLE')) { define('SCHWELLE', 0); }

session_set_cookie_params(['lifetime' => 0, 'path' => rtrim(str_replace(chr(92), '/', dirname($_SERVER['SCRIPT_NAME'])), '/') . '/', 'secure' => !empty($_SERVER['HTTPS']), 'httponly' => true, 'samesite' => 'Strict']);
session_name('sc_admin');
session_start();
header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");

$db = db();
$hash = cfg($db, 'passwort');
$msg = '';
if (empty($_SESSION['csrf'])) { $_SESSION['csrf'] = bin2hex(random_bytes(16)); }
$csrf_ok = fn() => hash_equals($_SESSION['csrf'], (string)($_POST['csrf'] ?? ''));

if ($_SERVER['REQUEST_METHOD'] === 'POST' && $csrf_ok()) {
    $a = $_POST['a'] ?? '';
    if ($a === 'einrichten' && $hash === null) {
        $code = is_file(__DIR__ . '/geheim.php') ? (string)(require __DIR__ . '/geheim.php') : '';
        $pw = (string)($_POST['pw'] ?? '');
        if ($code === '' || !hash_equals($code, trim((string)($_POST['code'] ?? '')))) { sleep(2); $msg = 'Einrichtungscode stimmt nicht.'; }
        elseif (strlen($pw) < 10) { $msg = 'Bitte mindestens 10 Zeichen.'; }
        elseif ($pw !== ($_POST['pw2'] ?? '')) { $msg = 'Die beiden Passwörter sind verschieden.'; }
        else { cfg_set($db, 'passwort', password_hash($pw, PASSWORD_DEFAULT)); $hash = cfg($db, 'passwort'); session_regenerate_id(true); $_SESSION['ok'] = true; }
    } elseif ($a === 'login' && $hash !== null) {
        if (password_verify((string)($_POST['pw'] ?? ''), $hash)) { session_regenerate_id(true); $_SESSION['ok'] = true; }
        else { sleep(2); $msg = 'Passwort falsch.'; }
    } elseif ($a === 'logout') { $_SESSION = []; session_destroy(); header('Location: admin.php'); exit; }
    elseif ($a === 'zeigen' && !empty($_SESSION['ok'])) { cfg_set($db, 'zeigen', ($_POST['v'] ?? '') === '1' ? '1' : '0'); }
    elseif ($a === 'pwneu' && !empty($_SESSION['ok'])) {
        $pw = (string)($_POST['pw'] ?? '');
        if (!password_verify((string)($_POST['alt'] ?? ''), $hash)) { sleep(2); $msg = 'Altes Passwort falsch.'; }
        elseif (strlen($pw) < 10 || $pw !== ($_POST['pw2'] ?? '')) { $msg = 'Neues Passwort: mindestens 10 Zeichen, zweimal gleich.'; }
        else { cfg_set($db, 'passwort', password_hash($pw, PASSWORD_DEFAULT)); $msg = 'Passwort geändert.'; }
    }
}
$in = !empty($_SESSION['ok']) && $hash !== null;
$t = $_SESSION['csrf'];
?><!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Staucast – Besuche</title>
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#0e1116);--ink:light-dark(#111,#e9edf2);--mute:light-dark(#5b6470,#98a2ae);--line:light-dark(#e3e6ea,#262c35);--accent:#9b1520}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,sans-serif}
main{max-width:860px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:24px;margin:0 0 4px;border-top:5px solid var(--accent);padding-top:10px}
h2{font-size:16px;margin:28px 0 8px}
.mute{color:var(--mute);font-size:13px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:16px 0}
.kpi{border:1px solid var(--line);border-radius:10px;padding:10px 12px}.kpi b{display:block;font-size:26px;line-height:1.1}.kpi span{font-size:12px;color:var(--mute)}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:6px 4px;border-bottom:1px solid var(--line);text-align:left}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.bar{height:10px;background:var(--accent);border-radius:3px;min-width:1px}
form.box{max-width:360px;margin:24px 0;display:grid;gap:10px}
input{font:inherit;padding:9px 10px;border-radius:8px;border:1px solid var(--line);background:transparent;color:var(--ink)}
button{font:600 14px system-ui;padding:9px 14px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer}
button.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
.msg{padding:8px 12px;border-radius:8px;background:light-dark(#fdf1f2,#251416);border:1px solid rgba(228,0,43,.4)}
svg{width:100%;height:160px;display:block}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
details{margin-top:28px}
</style></head><body><main>
<h1>Staucast · Besuche</h1>
<?php if ($msg): ?><p class="msg"><?= h($msg) ?></p><?php endif; ?>
<?php if ($hash === null): ?>
 <p>Erster Aufruf: Lege ein Passwort für diese Seite fest. Den Einrichtungscode findest du in der Datei <code>geheim.php</code>.</p>
 <form class="box" method="post"><input type="hidden" name="csrf" value="<?= h($t) ?>"><input type="hidden" name="a" value="einrichten">
  <input name="code" placeholder="Einrichtungscode" autocomplete="off" required>
  <input name="pw" type="password" placeholder="Neues Passwort (mindestens 10 Zeichen)" autocomplete="new-password" required>
  <input name="pw2" type="password" placeholder="Passwort wiederholen" autocomplete="new-password" required>
  <button>Passwort festlegen</button></form>
<?php elseif (!$in): ?>
 <form class="box" method="post"><input type="hidden" name="csrf" value="<?= h($t) ?>"><input type="hidden" name="a" value="login">
  <input name="pw" type="password" placeholder="Passwort" autocomplete="current-password" autofocus required>
  <button>Anmelden</button></form>
<?php else:
    $heute = date('Y-m-d');
    $tage = fn(int $n) => date('Y-m-d', strtotime("-$n days"));
    $sum = function (string $col, string $von, string $bis) use ($db): int {
        $s = $db->prepare("SELECT COALESCE(SUM($col),0) FROM hits WHERE day BETWEEN ? AND ?"); $s->execute([$von, $bis]); return (int)$s->fetchColumn();
    };
    $gesamt = (int)$db->query('SELECT COALESCE(SUM(visits),0) FROM hits')->fetchColumn();
    $seit = $db->query('SELECT MIN(day) FROM hits')->fetchColumn();
    // Besuche je Tag, letzte 30 Tage
    $s = $db->prepare('SELECT day, SUM(visits) v, SUM(views) a FROM hits WHERE day >= ? GROUP BY day'); $s->execute([$tage(29)]);
    $proTag = []; foreach ($s as $r) { $proTag[$r['day']] = [(int)$r['v'], (int)$r['a']]; }
    // Schlüssel sind Datumstexte: nicht mit ... entpacken (PHP würde sie als benannte Argumente lesen und abbrechen)
    $max = max(array_merge([1], array_map(fn($x) => $x[0], array_values($proTag))));
    $s = $db->prepare('SELECT page, SUM(views) a, SUM(visits) v FROM hits WHERE day >= ? GROUP BY page ORDER BY a DESC'); $s->execute([$tage(29)]);
    $seiten = $s->fetchAll(PDO::FETCH_ASSOC);
    $s = $db->prepare('SELECT host, SUM(n) n FROM refs WHERE day >= ? GROUP BY host ORDER BY n DESC LIMIT 15'); $s->execute([$tage(29)]);
    $refs = $s->fetchAll(PDO::FETCH_ASSOC);
    $zeigen = (cfg($db, 'zeigen') ?? '1') === '1';
    $gesamt = (int)$db->query('SELECT COALESCE(SUM(visits), 0) FROM hits')->fetchColumn();
    $wartet = $zeigen && $gesamt < SCHWELLE;
    $NAMEN = ['live' => 'Live-Karte', 'route' => 'Route', 'heatmap' => 'Heatmap', 'impressum' => 'Impressum', 'datenschutz' => 'Datenschutz'];
?>
 <p class="mute">Ein Besuch = ein Besucher pro Tag, egal wie viele Seiten. Seitenaufrufe zählen jedes Öffnen. <?= $seit ? 'Gezählt seit ' . h(date('d.m.Y', strtotime($seit))) . '.' : 'Noch keine Besuche.' ?></p>
 <div class="kpis">
  <div class="kpi"><b><?= number_format($sum('visits', $heute, $heute), 0, ',', '.') ?></b><span>Besuche heute</span></div>
  <div class="kpi"><b><?= number_format($sum('visits', $tage(1), $tage(1)), 0, ',', '.') ?></b><span>gestern</span></div>
  <div class="kpi"><b><?= number_format($sum('visits', $tage(6), $heute), 0, ',', '.') ?></b><span>letzte 7 Tage</span></div>
  <div class="kpi"><b><?= number_format($sum('visits', $tage(29), $heute), 0, ',', '.') ?></b><span>letzte 30 Tage</span></div>
  <div class="kpi"><b><?= number_format($gesamt, 0, ',', '.') ?></b><span>gesamt</span></div>
  <div class="kpi"><b><?= number_format($sum('views', $tage(29), $heute), 0, ',', '.') ?></b><span>Seitenaufrufe, 30 Tage</span></div>
 </div>
 <h2>Besuche pro Tag, letzte 30 Tage</h2>
 <svg viewBox="0 0 600 160" preserveAspectRatio="none" role="img" aria-label="Besuche pro Tag">
 <?php for ($i = 29; $i >= 0; $i--): $d = $tage($i); $v = $proTag[$d][0] ?? 0; $x = (29 - $i) * 20; $hgt = $v / $max * 140; ?>
  <rect x="<?= $x + 2 ?>" y="<?= 145 - $hgt ?>" width="16" height="<?= max(0.5, $hgt) ?>" fill="<?= $i === 0 ? '#e4002b' : '#9b1520' ?>"><title><?= h(date('d.m.', strtotime($d))) ?>: <?= $v ?> Besuche, <?= $proTag[$d][1] ?? 0 ?> Aufrufe</title></rect>
 <?php endfor; ?>
  <line x1="0" x2="600" y1="145.5" y2="145.5" stroke="currentColor" opacity=".2"/>
  <text x="2" y="158" font-size="10" fill="currentColor" opacity=".6"><?= h(date('d.m.', strtotime($tage(29)))) ?></text>
  <text x="598" y="158" font-size="10" fill="currentColor" opacity=".6" text-anchor="end">heute</text>
  <text x="2" y="10" font-size="10" fill="currentColor" opacity=".6">max. <?= $max ?></text>
 </svg>
 <h2>Seiten, letzte 30 Tage</h2>
 <table><tr><th>Seite</th><th class="n">Aufrufe</th><th class="n">davon Besuchsbeginn</th></tr>
 <?php foreach ($seiten as $r): ?><tr><td><?= h($NAMEN[$r['page']] ?? $r['page']) ?></td><td class="n"><?= number_format((int)$r['a'], 0, ',', '.') ?></td><td class="n"><?= number_format((int)$r['v'], 0, ',', '.') ?></td></tr><?php endforeach; ?>
 <?php if (!$seiten): ?><tr><td colspan="3" class="mute">Noch keine Aufrufe.</td></tr><?php endif; ?>
 </table>
 <h2>Woher die Besucher kommen, letzte 30 Tage</h2>
 <table><tr><th>Seite</th><th class="n">Besuche</th></tr>
 <?php foreach ($refs as $r): ?><tr><td><?= h($r['host']) ?></td><td class="n"><?= (int)$r['n'] ?></td></tr><?php endforeach; ?>
 <?php if (!$refs): ?><tr><td colspan="2" class="mute">Bisher keine Besuche über Links von anderen Seiten (direkt eingetippt oder über Lesezeichen zählt hier nicht).</td></tr><?php endif; ?>
 </table>
 <h2>Anzeige auf staucast.de</h2>
 <form method="post" class="row"><input type="hidden" name="csrf" value="<?= h($t) ?>"><input type="hidden" name="a" value="zeigen"><input type="hidden" name="v" value="<?= $zeigen ? '0' : '1' ?>">
  <span>Die Besuchszahl wird unten auf den Seiten <b><?= $wartet ? 'ab ' . number_format(SCHWELLE, 0, ',', '.') . ' Besuchen angezeigt' : ($zeigen ? 'angezeigt' : 'nicht angezeigt') ?></b>.<?= $wartet ? ' Bisher ' . number_format($gesamt, 0, ',', '.') . ', es fehlen noch ' . number_format(SCHWELLE - $gesamt, 0, ',', '.') . '.' : '' ?></span>
  <button class="ghost"><?= $zeigen ? 'Ausblenden' : 'Anzeigen' ?></button></form>
 <details><summary>Passwort ändern</summary>
  <form class="box" method="post"><input type="hidden" name="csrf" value="<?= h($t) ?>"><input type="hidden" name="a" value="pwneu">
   <input name="alt" type="password" placeholder="Altes Passwort" autocomplete="current-password" required>
   <input name="pw" type="password" placeholder="Neues Passwort (mindestens 10 Zeichen)" autocomplete="new-password" required>
   <input name="pw2" type="password" placeholder="Neues Passwort wiederholen" autocomplete="new-password" required>
   <button>Ändern</button></form></details>
 <form method="post" style="margin-top:24px"><input type="hidden" name="csrf" value="<?= h($t) ?>"><input type="hidden" name="a" value="logout"><button class="ghost">Abmelden</button></form>
<?php endif; ?>
</main></body></html>

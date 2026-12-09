<?php
// Staucast-Besuchszähler: gemeinsame Funktionen.
// Läuft auf eigenem Webspace (All-Inkl), ohne Cookies bei Besuchern und ohne gespeicherte IP-Adressen.
declare(strict_types=1);
date_default_timezone_set('Europe/Berlin');

const SEITEN = ['live', 'route', 'heatmap', 'impressum', 'datenschutz'];
const SCHWELLE = 500; // Erst ab so vielen Besuchen wird die Zahl öffentlich angezeigt.
const HERKUNFT_ERLAUBT = ['https://staucast.de', 'https://www.staucast.de', 'http://localhost:8765'];

function db(): PDO {
    $dir = __DIR__ . '/daten';
    if (!is_dir($dir)) { mkdir($dir, 0700); }
    if (!file_exists("$dir/.htaccess")) { file_put_contents("$dir/.htaccess", "Require all denied\n"); }
    $db = new PDO("sqlite:$dir/zaehler.sqlite", null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $db->exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;');
    $db->exec('CREATE TABLE IF NOT EXISTS hits(day TEXT, page TEXT, views INTEGER DEFAULT 0, visits INTEGER DEFAULT 0, PRIMARY KEY(day, page))');
    $db->exec('CREATE TABLE IF NOT EXISTS refs(day TEXT, host TEXT, n INTEGER DEFAULT 0, PRIMARY KEY(day, host))');
    $db->exec('CREATE TABLE IF NOT EXISTS seen(day TEXT, h TEXT, PRIMARY KEY(day, h))');
    $db->exec('CREATE TABLE IF NOT EXISTS cfg(k TEXT PRIMARY KEY, v TEXT)');
    return $db;
}

function cfg(PDO $db, string $k, ?string $default = null): ?string {
    $s = $db->prepare('SELECT v FROM cfg WHERE k=?'); $s->execute([$k]);
    $v = $s->fetchColumn();
    return $v === false ? $default : $v;
}

function cfg_set(PDO $db, string $k, string $v): void {
    $db->prepare('INSERT INTO cfg(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v')->execute([$k, $v]);
}

// Tägliches Zufalls-Salz: Aus IP und Browser wird nur ein Prüfwert gebildet, der am nächsten Tag
// nicht mehr zuzuordnen ist. Alte Prüfwerte und Salze werden gelöscht.
function salt(PDO $db, string $day): string {
    $s = cfg($db, "salz:$day");
    if ($s === null) {
        $s = bin2hex(random_bytes(16));
        cfg_set($db, "salz:$day", $s);
        $db->prepare("DELETE FROM cfg WHERE k LIKE 'salz:%' AND k <> ?")->execute(["salz:$day"]);
        $db->prepare('DELETE FROM seen WHERE day <> ?')->execute([$day]);
    }
    return $s;
}

function ist_bot(string $ua): bool {
    return $ua === '' || (bool)preg_match('/bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|httpclient/i', $ua);
}

function cors(): void {
    $o = $_SERVER['HTTP_ORIGIN'] ?? '';
    if (in_array($o, HERKUNFT_ERLAUBT, true)) {
        header("Access-Control-Allow-Origin: $o");
        header('Vary: Origin');
    }
}

function h(?string $s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }

<?php
// Zählt einen Seitenaufruf und gibt die Zahl der Besuche zurück.
//   hit.php?p=route&r=google.com   zählen (p = Seite, r = Herkunfts-Domain, optional)
//   hit.php?nur=1                  nur lesen
// Ein Besuch = ein Besucher pro Tag (über alle Seiten). Gespeichert werden nur Summen.
declare(strict_types=1);
require __DIR__ . '/lib.php';

cors();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');

try {
    $db = db();
    $day = date('Y-m-d');
    $page = $_GET['p'] ?? '';
    if (($_GET['nur'] ?? '') !== '1' && in_array($page, SEITEN, true)) {
        $ua = substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 300);
        if (!ist_bot($ua)) {
            $h = hash('sha256', salt($db, $day) . '|' . ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . $ua);
            $ins = $db->prepare('INSERT OR IGNORE INTO seen(day, h) VALUES(?, ?)');
            $ins->execute([$day, $h]);
            $neu = $ins->rowCount() > 0 ? 1 : 0;
            $db->prepare('INSERT INTO hits(day, page, views, visits) VALUES(?, ?, 1, ?)
                          ON CONFLICT(day, page) DO UPDATE SET views = views + 1, visits = visits + excluded.visits')
               ->execute([$day, $page, $neu]);
            $r = strtolower(trim((string)($_GET['r'] ?? '')));
            if ($neu && $r !== '' && preg_match('/^[a-z0-9.-]{3,80}$/', $r) && !preg_match('/(^|\.)staucast\.(de|com)$/', $r)) {
                $db->prepare('INSERT INTO refs(day, host, n) VALUES(?, ?, 1) ON CONFLICT(day, host) DO UPDATE SET n = n + 1')
                   ->execute([$day, preg_replace('/^www\./', '', $r)]);
            }
        }
    }
    $gesamt = (int)$db->query('SELECT COALESCE(SUM(visits), 0) FROM hits')->fetchColumn();
    $zeigen = cfg($db, 'zeigen', '1') === '1' && $gesamt >= SCHWELLE;
    echo json_encode(['besuche' => $zeigen ? $gesamt : null, 'seit' => $zeigen ? $db->query('SELECT MIN(day) FROM hits')->fetchColumn() : null]);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['fehler' => 'Zähler gerade nicht verfügbar']);
}

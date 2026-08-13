<?php
declare(strict_types=1);

define('DB_HOST', '127.0.0.1');
define('DB_NAME', 'portage');
define('DB_USER', 'root');
define('DB_PASS', '');
define('DB_CHARSET', 'utf8mb4');
define('TOKEN_SECRET', 'portage-xampp-change-me-in-production');

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function db(): PDO {
    static $pdo = null;
    if ($pdo === null) {
        $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=' . DB_CHARSET;
        $pdo = new PDO($dsn, DB_USER, DB_PASS, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
    }
    return $pdo;
}

function json_body(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function respond($data, int $code = 200): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function fail(string $message, int $code = 400): void {
    respond(['error' => $message], $code);
}

function make_token(int $userId, string $email): string {
    $payload = base64_encode(json_encode([
        'uid' => $userId,
        'email' => $email,
        'exp' => time() + 60 * 60 * 24 * 14,
    ]));
    $sig = hash_hmac('sha256', $payload, TOKEN_SECRET);
    return $payload . '.' . $sig;
}

function get_bearer_token(): ?string {
    $candidates = [];

    // Standard / redirected CGI vars (XAMPP often needs REDIRECT_)
    foreach (['HTTP_AUTHORIZATION', 'REDIRECT_HTTP_AUTHORIZATION', 'Authorization'] as $k) {
        if (!empty($_SERVER[$k])) $candidates[] = $_SERVER[$k];
    }

    // apache_request_headers / getallheaders
    if (function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        foreach ($headers as $key => $val) {
            if (strtolower($key) === 'authorization') $candidates[] = $val;
        }
    }
    if (function_exists('getallheaders')) {
        $headers = getallheaders();
        foreach ($headers as $key => $val) {
            if (strtolower($key) === 'authorization') $candidates[] = $val;
        }
    }

    // Custom fallback headers (set by the app if Apache strips Authorization)
    foreach (['HTTP_X_AUTH_TOKEN', 'REDIRECT_HTTP_X_AUTH_TOKEN'] as $k) {
        if (!empty($_SERVER[$k])) $candidates[] = 'Bearer ' . $_SERVER[$k];
    }

    // Query fallback for stubborn servers: ?token=
    if (!empty($_GET['token'])) {
        $candidates[] = 'Bearer ' . $_GET['token'];
    }

    foreach ($candidates as $hdr) {
        if (preg_match('/Bearer\s+(\S+)/i', $hdr, $m)) {
            return $m[1];
        }
        // raw token without Bearer prefix
        if (preg_match('/^[A-Za-z0-9+\/=._\-]+\.[A-Fa-f0-9]+$/', trim($hdr))) {
            return trim($hdr);
        }
    }
    return null;
}

function auth_user(): ?array {
    $token = get_bearer_token();
    if (!$token) return null;
    $parts = explode('.', $token, 2);
    if (count($parts) !== 2) return null;
    [$payload, $sig] = $parts;
    if (!hash_equals(hash_hmac('sha256', $payload, TOKEN_SECRET), $sig)) return null;
    $data = json_decode(base64_decode($payload), true);
    if (!$data || ($data['exp'] ?? 0) < time()) return null;
    $stmt = db()->prepare('SELECT id, name, email, phone, role FROM users WHERE id = ?');
    $stmt->execute([(int)$data['uid']]);
    $user = $stmt->fetch();
    return $user ?: null;
}

function require_auth(): array {
    $user = auth_user();
    if (!$user) fail('Unauthorized', 401);
    return $user;
}

function require_role(array $roles): array {
    $user = require_auth();
    if (!in_array($user['role'], $roles, true)) fail('Forbidden', 403);
    return $user;
}

function public_user(array $u): array {
    return [
        'id' => (string)$u['id'],
        'name' => $u['name'],
        'email' => $u['email'],
        'phone' => $u['phone'],
        'role' => $u['role'],
    ];
}

function calc_fee(string $category, string $size, string $speed, float $distanceKm, float $promoDiscount = 0): array {
    $base = [
        'food' => 3.99, 'groceries' => 4.49, 'pharmacy' => 5.99,
        'package' => 4.99, 'documents' => 3.49, 'anything' => 5.49,
    ][$category] ?? 5.49;
    $sizeFee = ['small' => 0, 'medium' => 1.5, 'large' => 3.25, 'xl' => 5.5][$size] ?? 0;
    $speedRate = ['standard' => 0, 'express' => 0.25, 'priority' => 0.5][$speed] ?? 0;
    $distanceFee = round(max(0.5, $distanceKm) * 0.95, 2);
    $speedSurcharge = round(($base + $sizeFee) * $speedRate, 2);
    $serviceFee = 1.49;
    $subtotal = round($base + $sizeFee + $distanceFee + $speedSurcharge + $serviceFee, 2);
    if ($subtotal < 4.99) $subtotal = 4.99;
    $discount = 0.0;
    if ($promoDiscount > 0 && $promoDiscount < 1) $discount = round($subtotal * $promoDiscount, 2);
    elseif ($promoDiscount >= 1) $discount = min($promoDiscount, $subtotal);
    $total = round(max(0, $subtotal - $discount), 2);
    $courierPayout = round(max(3, ($base + $sizeFee + $distanceFee + $speedSurcharge) * 0.82), 2);
    $eta = (int)round($distanceKm * ($speed === 'priority' ? 2.8 : ($speed === 'express' ? 3.5 : 4.2)) + ($speed === 'priority' ? 6 : ($speed === 'express' ? 8 : 12)));
    return [
        'baseFee' => $base, 'sizeFee' => $sizeFee, 'distanceFee' => $distanceFee,
        'speedSurcharge' => $speedSurcharge, 'serviceFee' => $serviceFee,
        'promoDiscount' => $discount, 'total' => $total, 'courierPayout' => $courierPayout,
        'distanceKm' => round(max(0.5, $distanceKm), 2), 'etaMin' => $eta,
    ];
}

function map_order(array $o): array {
    return [
        'id' => (string)$o['id'],
        'source' => $o['source'] ?? 'customer',
        'category' => $o['category'],
        'size' => $o['size_tier'],
        'speed' => $o['speed'],
        'status' => $o['status'],
        'pickup' => ['address' => $o['pickup_address']],
        'dropoff' => ['address' => $o['dropoff_address']],
        'customerName' => $o['customer_name'] ?? null,
        'customerPhone' => $o['customer_phone'] ?? null,
        'total' => (float)$o['total'],
        'payout' => (float)$o['courier_payout'],
        'etaMin' => (int)$o['eta_min'],
        'distanceKm' => (float)$o['distance_km'],
        'courierId' => $o['courier_id'] ? (string)$o['courier_id'] : null,
        'courierName' => $o['courier_name'] ?? null,
        'courierRating' => isset($o['courier_rating']) ? (float)$o['courier_rating'] : null,
        'storeId' => $o['store_id'] ? (string)$o['store_id'] : null,
        'storeName' => $o['store_name'] ?? null,
        'description' => $o['description'] ?? null,
        'items' => json_decode($o['items_json'] ?? '[]', true) ?: [],
        'rating' => $o['rating'] ? (int)$o['rating'] : null,
        'tip' => (float)($o['tip'] ?? 0),
        'createdAt' => strtotime($o['created_at']) * 1000,
    ];
}

function log_event(int $orderId, string $status, ?string $note = null): void {
    $stmt = db()->prepare('INSERT INTO order_events (order_id, status, note) VALUES (?,?,?)');
    $stmt->execute([$orderId, $status, $note]);
}


function credit_wallet(int $courierId, float $amount, string $type, ?int $orderId = null, ?string $description = null): float {
    if ($amount == 0.0) {
        $row = db()->prepare('SELECT wallet_balance FROM couriers WHERE id = ?');
        $row->execute([$courierId]);
        return (float)($row->fetchColumn() ?: 0);
    }
    db()->prepare('UPDATE couriers SET wallet_balance = wallet_balance + ?, lifetime_earnings = lifetime_earnings + GREATEST(?, 0) WHERE id = ?')
        ->execute([$amount, $amount, $courierId]);
    $bal = db()->prepare('SELECT wallet_balance FROM couriers WHERE id = ?');
    $bal->execute([$courierId]);
    $balanceAfter = (float)$bal->fetchColumn();
    db()->prepare('INSERT INTO wallet_transactions (courier_id, order_id, type, amount, balance_after, description) VALUES (?,?,?,?,?,?)')
        ->execute([$courierId, $orderId, $type, $amount, $balanceAfter, $description]);
    return $balanceAfter;
}

function courier_for_user(int $userId): ?array {
    $stmt = db()->prepare('SELECT * FROM couriers WHERE user_id = ? LIMIT 1');
    $stmt->execute([$userId]);
    $c = $stmt->fetch();
    return $c ?: null;
}

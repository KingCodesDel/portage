<?php
/**
 * Open once: http://localhost/portage-xampp/api/migrate_fix_columns.php
 */
require_once __DIR__ . '/config.php';

$pdo = db();
$added = [];

function column_exists(PDO $pdo, string $table, string $col): bool {
    $stmt = $pdo->prepare("SHOW COLUMNS FROM `$table` LIKE ?");
    $stmt->execute([$col]);
    return (bool)$stmt->fetch();
}

function table_exists(PDO $pdo, string $table): bool {
    $stmt = $pdo->prepare('SHOW TABLES LIKE ?');
    $stmt->execute([$table]);
    return (bool)$stmt->fetch();
}

$alters = [
    ['orders', 'customer_name', "ALTER TABLE orders ADD COLUMN customer_name VARCHAR(120) DEFAULT NULL AFTER dropoff_address"],
    ['orders', 'customer_phone', "ALTER TABLE orders ADD COLUMN customer_phone VARCHAR(40) DEFAULT NULL AFTER customer_name"],
    ['orders', 'source', "ALTER TABLE orders ADD COLUMN source ENUM('customer','store') NOT NULL DEFAULT 'customer' AFTER courier_id"],
    ['orders', 'store_id', "ALTER TABLE orders ADD COLUMN store_id INT UNSIGNED DEFAULT NULL AFTER customer_id"],
    ['couriers', 'completed_today', "ALTER TABLE couriers ADD COLUMN completed_today INT DEFAULT 0 AFTER earnings_today"],
    ['couriers', 'wallet_balance', "ALTER TABLE couriers ADD COLUMN wallet_balance DECIMAL(12,2) DEFAULT 0 AFTER completed_today"],
    ['couriers', 'lifetime_earnings', "ALTER TABLE couriers ADD COLUMN lifetime_earnings DECIMAL(12,2) DEFAULT 0 AFTER wallet_balance"],
];

foreach ($alters as [$table, $col, $sql]) {
    try {
        if (!column_exists($pdo, $table, $col)) {
            $pdo->exec($sql);
            $added[] = "$table.$col";
        }
    } catch (Throwable $e) {
        $added[] = "$table.$col FAILED: " . $e->getMessage();
    }
}

if (!table_exists($pdo, 'wallet_transactions')) {
    $pdo->exec("CREATE TABLE wallet_transactions (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      courier_id INT UNSIGNED NOT NULL,
      order_id INT UNSIGNED DEFAULT NULL,
      type ENUM('delivery','tip','bonus','payout','adjustment') NOT NULL,
      amount DECIMAL(12,2) NOT NULL,
      balance_after DECIMAL(12,2) NOT NULL,
      description VARCHAR(255) DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB");
    $added[] = 'wallet_transactions';
}

if (!table_exists($pdo, 'payout_requests')) {
    $pdo->exec("CREATE TABLE payout_requests (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      courier_id INT UNSIGNED NOT NULL,
      amount DECIMAL(12,2) NOT NULL,
      method VARCHAR(40) DEFAULT 'bank',
      account_details VARCHAR(255) DEFAULT NULL,
      status ENUM('pending','approved','paid','rejected') DEFAULT 'pending',
      admin_note VARCHAR(255) DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      processed_at TIMESTAMP NULL DEFAULT NULL
    ) ENGINE=InnoDB");
    $added[] = 'payout_requests';
}

if (!table_exists($pdo, 'stores')) {
    $pdo->exec("CREATE TABLE stores (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      name VARCHAR(160) NOT NULL,
      category VARCHAR(60) DEFAULT 'general',
      address VARCHAR(255) NOT NULL,
      phone VARCHAR(40) DEFAULT NULL,
      is_open TINYINT(1) DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB");
    $added[] = 'stores';
}

respond(['ok' => true, 'added' => $added, 'message' => 'Migration done.']);

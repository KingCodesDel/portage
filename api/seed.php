<?php
/**
 * Run ONCE after importing database.sql:
 * http://localhost/portage-xampp/api/seed.php
 */
require_once __DIR__ . '/config.php';

$hash = password_hash('demo123', PASSWORD_BCRYPT);

$accounts = [
  ['Alex Rivera', 'alex@portage.app', '+1 415 555 0199', 'customer'],
  ['Marcus Chen', 'marcus@portage.app', '+1 415 555 0142', 'courier'],
  ['Harbor Kitchen', 'store@portage.app', '+1 415 555 0200', 'store'],
  ['Portage Admin', 'admin@portage.app', null, 'admin'],
];

foreach ($accounts as [$name, $email, $phone, $role]) {
  $stmt = db()->prepare('SELECT id FROM users WHERE email = ?');
  $stmt->execute([$email]);
  $row = $stmt->fetch();
  if ($row) {
    db()->prepare('UPDATE users SET password_hash = ?, name = ?, role = ?, phone = ? WHERE id = ?')
      ->execute([$hash, $name, $role, $phone, $row['id']]);
    $uid = (int)$row['id'];
  } else {
    db()->prepare('INSERT INTO users (name, email, phone, password_hash, role) VALUES (?,?,?,?,?)')
      ->execute([$name, $email, $phone, $hash, $role]);
    $uid = (int)db()->lastInsertId();
  }

  if ($role === 'courier') {
    $c = db()->prepare('SELECT id FROM couriers WHERE user_id = ?');
    $c->execute([$uid]);
    if (!$c->fetch()) {
      db()->prepare('INSERT INTO couriers (user_id, name, avatar, vehicle, capacity, status) VALUES (?,?,?,?,?,?)')
        ->execute([$uid, $name, 'MC', 'bike', 'medium', 'offline']);
    } else {
      db()->prepare('UPDATE couriers SET name = ? WHERE user_id = ?')->execute([$name, $uid]);
    }
  }

  if ($role === 'store') {
    $s = db()->prepare('SELECT id FROM stores WHERE user_id = ?');
    $s->execute([$uid]);
    if (!$s->fetch()) {
      db()->prepare('INSERT INTO stores (user_id, name, category, address, phone, is_open) VALUES (?,?,?,?,?,1)')
        ->execute([$uid, 'Harbor Kitchen', 'food', '450 Mission St, San Francisco, CA 94105', $phone]);
    }
  }
}

respond([
  'ok' => true,
  'message' => 'All demo passwords set to demo123',
  'dashboards' => [
    'customer' => 'alex@portage.app',
    'driver'   => 'marcus@portage.app',
    'store'    => 'store@portage.app',
    'admin'    => 'admin@portage.app',
  ],
  'password' => 'demo123',
]);

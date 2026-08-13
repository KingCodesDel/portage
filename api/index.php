<?php
require_once __DIR__ . '/config.php';

$route = $_GET['r'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];
if ($route === '' && !empty($_SERVER['PATH_INFO'])) {
    $route = ltrim($_SERVER['PATH_INFO'], '/');
}
$route = trim($route, '/');

try {
    if ($route === 'health' && $method === 'GET') {
        respond(['ok' => true, 'service' => 'portage-mysql', 'time' => date('c')]);
    }

    // —— Auth ——
    if ($route === 'auth/signup' && $method === 'POST') {
        $b = json_body();
        $name = trim($b['name'] ?? '');
        $email = strtolower(trim($b['email'] ?? ''));
        $phone = trim($b['phone'] ?? '');
        $password = $b['password'] ?? '';
        $role = $b['role'] ?? 'customer';
        if (!in_array($role, ['customer', 'courier', 'store'], true)) $role = 'customer';
        if ($name === '') fail('Name is required');
        if (!str_contains($email, '@')) fail('Enter a valid email');
        if (strlen($password) < 6) fail('Password must be at least 6 characters');
        $hash = password_hash($password, PASSWORD_BCRYPT);
        try {
            $stmt = db()->prepare('INSERT INTO users (name, email, phone, password_hash, role) VALUES (?,?,?,?,?)');
            $stmt->execute([$name, $email, $phone ?: null, $hash, $role]);
        } catch (PDOException $e) {
            fail('Email already registered', 409);
        }
        $id = (int)db()->lastInsertId();
        if ($role === 'courier') {
            $av = strtoupper(substr(preg_replace('/[^a-zA-Z]/', '', $name), 0, 2) ?: 'DR');
            db()->prepare('INSERT INTO couriers (user_id, name, avatar, vehicle, capacity, status) VALUES (?,?,?,?,?,?)')
                ->execute([$id, $name, $av, $b['vehicle'] ?? 'bike', 'medium', 'offline']);
        }
        if ($role === 'store') {
            db()->prepare('INSERT INTO stores (user_id, name, category, address, phone) VALUES (?,?,?,?,?)')
                ->execute([$id, $b['storeName'] ?? $name, $b['category'] ?? 'general', $b['address'] ?? 'San Francisco, CA', $phone ?: null]);
        }
        $user = ['id' => $id, 'name' => $name, 'email' => $email, 'phone' => $phone, 'role' => $role];
        respond(['accessToken' => make_token($id, $email), 'user' => public_user($user)], 201);
    }

    if ($route === 'auth/login' && $method === 'POST') {
        $b = json_body();
        $email = strtolower(trim($b['email'] ?? ''));
        $password = $b['password'] ?? '';
        $stmt = db()->prepare('SELECT * FROM users WHERE email = ?');
        $stmt->execute([$email]);
        $user = $stmt->fetch();
        if (!$user || !password_verify($password, $user['password_hash'])) {
            fail('Invalid email or password', 401);
        }
        respond(['accessToken' => make_token((int)$user['id'], $user['email']), 'user' => public_user($user)]);
    }

    if ($route === 'auth/me' && $method === 'GET') {
        respond(['user' => public_user(require_auth())]);
    }

    // —— Customer quotes / orders ——
    if ($route === 'orders/quotes' && $method === 'POST') {
        require_auth();
        $b = json_body();
        $promo = 0;
        $code = strtoupper(trim($b['promoCode'] ?? ''));
        if ($code === 'PORTAGE10') $promo = 0.1;
        if ($code === 'WELCOME5') $promo = 5;
        if ($code === 'FAST20') $promo = 0.2;
        $pickup = $b['pickup']['address'] ?? '';
        $dropoff = $b['dropoff']['address'] ?? '';
        $dist = 1.5 + ((strlen($pickup) * 7 + strlen($dropoff) * 13) % 40) / 10;
        $fee = calc_fee($b['category'] ?? 'anything', $b['size'] ?? 'small', $b['speed'] ?? 'standard', $dist, $promo);
        respond(['quote' => $fee]);
    }

    if ($route === 'orders' && $method === 'POST') {
        $user = require_auth();
        $b = json_body();
        $category = $b['category'] ?? 'anything';
        $pickup = trim($b['pickup']['address'] ?? $b['pickupAddress'] ?? '');
        $dropoff = trim($b['dropoff']['address'] ?? $b['dropoffAddress'] ?? '');

        $storeId = null;
        $source = 'customer';
        $customerName = $user['name'];
        $customerPhone = $user['phone'];
        $customerId = (int)$user['id'];

        // Store-created job — pickup can be typed in (defaults to store address)
        if (($b['source'] ?? '') === 'store' || $user['role'] === 'store') {
            $source = 'store';
            $st = db()->prepare('SELECT * FROM stores WHERE user_id = ? LIMIT 1');
            $st->execute([(int)$user['id']]);
            $store = $st->fetch();
            if (!$store) fail('No store profile');
            $storeId = (int)$store['id'];
            if ($pickup === '') $pickup = $store['address'];
            $customerName = trim($b['customerName'] ?? 'Customer');
            $customerPhone = $b['customerPhone'] ?? null;
            $customerId = null;
        }

        if ($pickup === '' || $dropoff === '') fail('Pickup and drop-off addresses are required');

        $promo = 0;
        $code = strtoupper(trim($b['promoCode'] ?? ''));
        if ($code === 'PORTAGE10') $promo = 0.1;
        if ($code === 'WELCOME5') $promo = 5;
        if ($code === 'FAST20') $promo = 0.2;
        $dist = 1.5 + ((strlen($pickup) * 7 + strlen($dropoff) * 13) % 40) / 10;
        $fee = calc_fee($category, $b['size'] ?? 'small', $b['speed'] ?? 'standard', $dist, $promo);

        $status = 'available'; // open for drivers
        $stmt = db()->prepare('INSERT INTO orders (
          customer_id, store_id, source, category, size_tier, speed, status, items_json, description,
          pickup_address, dropoff_address, customer_name, customer_phone, distance_km, eta_min,
          base_fee, size_fee, distance_fee, speed_surcharge, service_fee, promo_discount, total, courier_payout,
          leave_at_door, contactless, delivery_notes
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
        $stmt->execute([
            $customerId, $storeId, $source, $category, $b['size'] ?? 'small', $b['speed'] ?? 'standard', $status,
            json_encode($b['items'] ?? []), $b['description'] ?? null,
            $pickup, $dropoff, $customerName, $customerPhone, $fee['distanceKm'], $fee['etaMin'],
            $fee['baseFee'], $fee['sizeFee'], $fee['distanceFee'], $fee['speedSurcharge'], $fee['serviceFee'],
            $fee['promoDiscount'], $fee['total'], $fee['courierPayout'],
            !empty($b['leaveAtDoor']) ? 1 : 0, !empty($b['contactless']) ? 1 : 0, $b['deliveryNotes'] ?? null,
        ]);
        $orderId = (int)db()->lastInsertId();
        log_event($orderId, $status, 'Order created');
        $row = db()->query("SELECT o.*, c.name AS courier_name, c.rating AS courier_rating, s.name AS store_name
            FROM orders o LEFT JOIN couriers c ON c.id = o.courier_id LEFT JOIN stores s ON s.id = o.store_id
            WHERE o.id = $orderId")->fetch();
        respond(['order' => map_order($row)], 201);
    }

    if ($route === 'orders' && $method === 'GET') {
        $user = require_auth();
        if ($user['role'] === 'admin') {
            $rows = db()->query("SELECT o.*, c.name AS courier_name, c.rating AS courier_rating, s.name AS store_name
                FROM orders o LEFT JOIN couriers c ON c.id = o.courier_id LEFT JOIN stores s ON s.id = o.store_id
                ORDER BY o.created_at DESC LIMIT 100")->fetchAll();
        } elseif ($user['role'] === 'store') {
            $st = db()->prepare('SELECT id FROM stores WHERE user_id = ?');
            $st->execute([(int)$user['id']]);
            $store = $st->fetch();
            if (!$store) respond(['orders' => []]);
            $stmt = db()->prepare("SELECT o.*, c.name AS courier_name, c.rating AS courier_rating, s.name AS store_name
                FROM orders o LEFT JOIN couriers c ON c.id = o.courier_id LEFT JOIN stores s ON s.id = o.store_id
                WHERE o.store_id = ? ORDER BY o.created_at DESC LIMIT 50");
            $stmt->execute([(int)$store['id']]);
            $rows = $stmt->fetchAll();
        } elseif ($user['role'] === 'courier') {
            $cr = db()->prepare('SELECT id FROM couriers WHERE user_id = ?');
            $cr->execute([(int)$user['id']]);
            $courier = $cr->fetch();
            if (!$courier) respond(['orders' => []]);
            $stmt = db()->prepare("SELECT o.*, c.name AS courier_name, c.rating AS courier_rating, s.name AS store_name
                FROM orders o LEFT JOIN couriers c ON c.id = o.courier_id LEFT JOIN stores s ON s.id = o.store_id
                WHERE o.courier_id = ? ORDER BY o.created_at DESC LIMIT 50");
            $stmt->execute([(int)$courier['id']]);
            $rows = $stmt->fetchAll();
        } else {
            $stmt = db()->prepare("SELECT o.*, c.name AS courier_name, c.rating AS courier_rating, s.name AS store_name
                FROM orders o LEFT JOIN couriers c ON c.id = o.courier_id LEFT JOIN stores s ON s.id = o.store_id
                WHERE o.customer_id = ? ORDER BY o.created_at DESC LIMIT 50");
            $stmt->execute([(int)$user['id']]);
            $rows = $stmt->fetchAll();
        }
        respond(['orders' => array_map('map_order', $rows)]);
    }

    if (preg_match('#^orders/(\d+)/status$#', $route, $m) && $method === 'POST') {
        require_auth();
        $b = json_body();
        $status = $b['status'] ?? '';
        $allowed = ['available','accepted','heading_pickup','arrived_pickup','collected','heading_dropoff','arrived_dropoff','delivered','cancelled'];
        if (!in_array($status, $allowed, true)) fail('Invalid status');
        $oid = (int)$m[1];
        db()->prepare('UPDATE orders SET status = ? WHERE id = ?')->execute([$status, $oid]);
        log_event($oid, $status);
        if ($status === 'delivered') {
            $row = db()->prepare('SELECT courier_id, courier_payout, tip FROM orders WHERE id = ?');
            $row->execute([$oid]);
            $o = $row->fetch();
            if ($o && $o['courier_id']) {
                $cid = (int)$o['courier_id'];
                $payout = (float)$o['courier_payout'];
                $tip = (float)$o['tip'];
                $totalEarn = $payout + $tip;
                db()->prepare("UPDATE couriers SET status = 'online', earnings_today = earnings_today + ?, completed_today = completed_today + 1 WHERE id = ?")
                    ->execute([$totalEarn, $cid]);
                // Credit wallet (idempotent-ish: skip if already logged for this order+delivery)
                $exists = db()->prepare("SELECT id FROM wallet_transactions WHERE order_id = ? AND type = 'delivery' LIMIT 1");
                $exists->execute([$oid]);
                if (!$exists->fetch()) {
                    if ($payout > 0) {
                        credit_wallet($cid, $payout, 'delivery', $oid, "Delivery payout · order #$oid");
                    }
                    if ($tip > 0) {
                        credit_wallet($cid, $tip, 'tip', $oid, "Customer tip · order #$oid");
                    }
                }
            }
        }
        respond(['ok' => true, 'status' => $status]);
    }

    if (preg_match('#^orders/(\d+)/rate$#', $route, $m) && $method === 'POST') {
        $user = require_auth();
        $b = json_body();
        $oid = (int)$m[1];
        $tip = (float)($b['tip'] ?? 0);
        $rating = (int)($b['rating'] ?? 5);
        db()->prepare('UPDATE orders SET rating = ?, tip = ? WHERE id = ?')->execute([$rating, $tip, $oid]);
        // Credit tip to wallet if not already credited
        if ($tip > 0) {
            $ord = db()->prepare('SELECT courier_id FROM orders WHERE id = ?');
            $ord->execute([$oid]);
            $o = $ord->fetch();
            if ($o && $o['courier_id']) {
                $exists = db()->prepare("SELECT id FROM wallet_transactions WHERE order_id = ? AND type = 'tip' LIMIT 1");
                $exists->execute([$oid]);
                if (!$exists->fetch()) {
                    credit_wallet((int)$o['courier_id'], $tip, 'tip', $oid, "Customer tip · order #$oid");
                    db()->prepare('UPDATE couriers SET earnings_today = earnings_today + ? WHERE id = ?')
                        ->execute([$tip, (int)$o['courier_id']]);
                }
            }
        }
        respond(['ok' => true]);
    }

    // —— Courier ——
    if ($route === 'courier/me' && $method === 'GET') {
        $user = require_role(['courier', 'admin']);
        $stmt = db()->prepare('SELECT * FROM couriers WHERE user_id = ? LIMIT 1');
        $stmt->execute([(int)$user['id']]);
        $c = $stmt->fetch();
        if (!$c) fail('No courier profile', 404);
        respond(['courier' => $c]);
    }

    if ($route === 'courier/online' && $method === 'POST') {
        $user = require_role(['courier']);
        db()->prepare("UPDATE couriers SET status = 'online' WHERE user_id = ?")->execute([(int)$user['id']]);
        $stmt = db()->prepare('SELECT * FROM couriers WHERE user_id = ?');
        $stmt->execute([(int)$user['id']]);
        respond(['courier' => $stmt->fetch()]);
    }

    if ($route === 'courier/offline' && $method === 'POST') {
        $user = require_role(['courier']);
        db()->prepare("UPDATE couriers SET status = 'offline' WHERE user_id = ?")->execute([(int)$user['id']]);
        respond(['ok' => true]);
    }

    if ($route === 'courier/jobs' && $method === 'GET') {
        $user = require_role(['courier']);
        $stmt = db()->prepare('SELECT id FROM couriers WHERE user_id = ?');
        $stmt->execute([(int)$user['id']]);
        $courier = $stmt->fetch();
        if (!$courier) respond(['available' => [], 'active' => null]);

        $available = db()->query("SELECT o.*, s.name AS store_name FROM orders o
            LEFT JOIN stores s ON s.id = o.store_id
            WHERE o.status = 'available' AND o.courier_id IS NULL
            ORDER BY o.created_at DESC LIMIT 20")->fetchAll();

        $active = db()->prepare("SELECT o.*, s.name AS store_name FROM orders o
            LEFT JOIN stores s ON s.id = o.store_id
            WHERE o.courier_id = ? AND o.status NOT IN ('delivered','cancelled')
            ORDER BY o.updated_at DESC LIMIT 1");
        $active->execute([(int)$courier['id']]);
        $activeRow = $active->fetch() ?: null;

        respond([
            'available' => array_map('map_order', $available),
            'active' => $activeRow ? map_order($activeRow) : null,
        ]);
    }

    if (preg_match('#^courier/jobs/(\d+)/accept$#', $route, $m) && $method === 'POST') {
        $user = require_role(['courier']);
        $stmt = db()->prepare('SELECT * FROM couriers WHERE user_id = ?');
        $stmt->execute([(int)$user['id']]);
        $courier = $stmt->fetch();
        if (!$courier) fail('No courier profile');
        if ($courier['status'] === 'offline') fail('Go online first');

        $oid = (int)$m[1];
        $ord = db()->prepare("SELECT * FROM orders WHERE id = ? AND status = 'available' AND courier_id IS NULL");
        $ord->execute([$oid]);
        $order = $ord->fetch();
        if (!$order) fail('Job no longer available', 409);

        db()->prepare("UPDATE orders SET courier_id = ?, status = 'accepted' WHERE id = ?")
            ->execute([(int)$courier['id'], $oid]);
        db()->prepare("UPDATE couriers SET status = 'busy' WHERE id = ?")->execute([(int)$courier['id']]);
        log_event($oid, 'accepted', 'Accepted by ' . $courier['name']);

        $row = db()->query("SELECT o.*, c.name AS courier_name, c.rating AS courier_rating, s.name AS store_name
            FROM orders o LEFT JOIN couriers c ON c.id = o.courier_id LEFT JOIN stores s ON s.id = o.store_id
            WHERE o.id = $oid")->fetch();
        respond(['order' => map_order($row)]);
    }

    // —— Store ——
    if ($route === 'store/me' && $method === 'GET') {
        $user = require_role(['store', 'admin']);
        $stmt = db()->prepare('SELECT * FROM stores WHERE user_id = ? LIMIT 1');
        $stmt->execute([(int)$user['id']]);
        $s = $stmt->fetch();
        if (!$s && $user['role'] === 'store') fail('No store profile', 404);
        respond(['store' => $s]);
    }

    if ($route === 'store/stats' && $method === 'GET') {
        $user = require_role(['store']);
        $st = db()->prepare('SELECT id FROM stores WHERE user_id = ?');
        $st->execute([(int)$user['id']]);
        $store = $st->fetch();
        if (!$store) respond(['pending' => 0, 'active' => 0, 'delivered' => 0, 'revenue' => 0]);
        $sid = (int)$store['id'];
        $pending = (int)db()->query("SELECT COUNT(*) FROM orders WHERE store_id = $sid AND status = 'available'")->fetchColumn();
        $active = (int)db()->query("SELECT COUNT(*) FROM orders WHERE store_id = $sid AND status NOT IN ('available','delivered','cancelled')")->fetchColumn();
        $delivered = (int)db()->query("SELECT COUNT(*) FROM orders WHERE store_id = $sid AND status = 'delivered'")->fetchColumn();
        $revenue = (float)db()->query("SELECT COALESCE(SUM(total),0) FROM orders WHERE store_id = $sid AND status = 'delivered'")->fetchColumn();
        respond(compact('pending', 'active', 'delivered', 'revenue'));
    }

    // —— Driver wallet ——
    if ($route === 'courier/wallet' && $method === 'GET') {
        $user = require_role(['courier']);
        $c = courier_for_user((int)$user['id']);
        if (!$c) fail('No courier profile', 404);
        $pending = db()->prepare("SELECT COALESCE(SUM(amount),0) FROM payout_requests WHERE courier_id = ? AND status = 'pending'");
        $pending->execute([(int)$c['id']]);
        $pendingAmt = (float)$pending->fetchColumn();
        respond([
            'wallet' => [
                'balance' => (float)$c['wallet_balance'],
                'lifetime' => (float)$c['lifetime_earnings'],
                'earningsToday' => (float)$c['earnings_today'],
                'completedToday' => (int)$c['completed_today'],
                'pendingPayout' => $pendingAmt,
                'available' => max(0, (float)$c['wallet_balance'] - $pendingAmt),
            ],
        ]);
    }

    if ($route === 'courier/wallet/transactions' && $method === 'GET') {
        $user = require_role(['courier']);
        $c = courier_for_user((int)$user['id']);
        if (!$c) fail('No courier profile', 404);
        $stmt = db()->prepare('SELECT * FROM wallet_transactions WHERE courier_id = ? ORDER BY created_at DESC LIMIT 50');
        $stmt->execute([(int)$c['id']]);
        $rows = array_map(static function ($r) {
            return [
                'id' => (string)$r['id'],
                'type' => $r['type'],
                'amount' => (float)$r['amount'],
                'balanceAfter' => (float)$r['balance_after'],
                'description' => $r['description'],
                'orderId' => $r['order_id'] ? (string)$r['order_id'] : null,
                'createdAt' => strtotime($r['created_at']) * 1000,
            ];
        }, $stmt->fetchAll());
        respond(['transactions' => $rows]);
    }

    if ($route === 'courier/wallet/payouts' && $method === 'GET') {
        $user = require_role(['courier']);
        $c = courier_for_user((int)$user['id']);
        if (!$c) fail('No courier profile', 404);
        $stmt = db()->prepare('SELECT * FROM payout_requests WHERE courier_id = ? ORDER BY created_at DESC LIMIT 30');
        $stmt->execute([(int)$c['id']]);
        respond(['payouts' => $stmt->fetchAll()]);
    }

    if ($route === 'courier/wallet/payout' && $method === 'POST') {
        $user = require_role(['courier']);
        $c = courier_for_user((int)$user['id']);
        if (!$c) fail('No courier profile', 404);
        $b = json_body();
        $amount = round((float)($b['amount'] ?? 0), 2);
        if ($amount < 5) fail('Minimum payout is $5.00');
        $pending = db()->prepare("SELECT COALESCE(SUM(amount),0) FROM payout_requests WHERE courier_id = ? AND status = 'pending'");
        $pending->execute([(int)$c['id']]);
        $pendingAmt = (float)$pending->fetchColumn();
        $available = (float)$c['wallet_balance'] - $pendingAmt;
        if ($amount > $available + 0.001) fail('Amount exceeds available balance');
        $method = in_array($b['method'] ?? '', ['bank', 'mobile_money', 'paypal'], true) ? $b['method'] : 'bank';
        $details = trim($b['accountDetails'] ?? '');
        if ($details === '') fail('Account details required');
        db()->prepare('INSERT INTO payout_requests (courier_id, amount, method, account_details, status) VALUES (?,?,?,?,?)')
            ->execute([(int)$c['id'], $amount, $method, $details, 'pending']);
        respond(['ok' => true, 'message' => 'Payout request submitted', 'id' => (string)db()->lastInsertId()], 201);
    }

    // —— Admin payouts ——
    if ($route === 'admin/payouts' && $method === 'GET') {
        require_role(['admin']);
        $rows = db()->query("SELECT p.*, c.name AS courier_name FROM payout_requests p
            LEFT JOIN couriers c ON c.id = p.courier_id ORDER BY p.created_at DESC LIMIT 100")->fetchAll();
        respond(['payouts' => $rows]);
    }

    if (preg_match('#^admin/payouts/(\d+)$#', $route, $m) && $method === 'POST') {
        require_role(['admin']);
        $b = json_body();
        $action = $b['action'] ?? ''; // approve | reject | paid
        $id = (int)$m[1];
        $stmt = db()->prepare('SELECT * FROM payout_requests WHERE id = ?');
        $stmt->execute([$id]);
        $payout = $stmt->fetch();
        if (!$payout) fail('Payout not found', 404);
        $cid = (int)$payout['courier_id'];
        $amount = (float)$payout['amount'];

        if ($action === 'approve' && $payout['status'] === 'pending') {
            db()->prepare("UPDATE payout_requests SET status = 'approved', processed_at = NOW(), admin_note = ? WHERE id = ?")
                ->execute([$b['note'] ?? null, $id]);
            respond(['ok' => true, 'status' => 'approved']);
        }
        if ($action === 'paid' && in_array($payout['status'], ['pending', 'approved'], true)) {
            // Debit wallet
            $c = db()->prepare('SELECT wallet_balance FROM couriers WHERE id = ?');
            $c->execute([$cid]);
            $bal = (float)$c->fetchColumn();
            if ($amount > $bal + 0.001) fail('Courier balance too low');
            credit_wallet($cid, -$amount, 'payout', null, "Payout #$id paid");
            db()->prepare("UPDATE payout_requests SET status = 'paid', processed_at = NOW(), admin_note = ? WHERE id = ?")
                ->execute([$b['note'] ?? 'Paid', $id]);
            respond(['ok' => true, 'status' => 'paid']);
        }
        if ($action === 'reject' && $payout['status'] === 'pending') {
            db()->prepare("UPDATE payout_requests SET status = 'rejected', processed_at = NOW(), admin_note = ? WHERE id = ?")
                ->execute([$b['note'] ?? 'Rejected', $id]);
            respond(['ok' => true, 'status' => 'rejected']);
        }
        fail('Invalid action or status');
    }

    // —— Admin ——
    if ($route === 'admin/stats' && $method === 'GET') {
        require_role(['admin']);
        respond([
            'users' => (int)db()->query('SELECT COUNT(*) FROM users')->fetchColumn(),
            'orders' => (int)db()->query('SELECT COUNT(*) FROM orders')->fetchColumn(),
            'stores' => (int)db()->query('SELECT COUNT(*) FROM stores')->fetchColumn(),
            'couriers' => (int)db()->query('SELECT COUNT(*) FROM couriers')->fetchColumn(),
            'onlineCouriers' => (int)db()->query("SELECT COUNT(*) FROM couriers WHERE status = 'online'")->fetchColumn(),
            'availableJobs' => (int)db()->query("SELECT COUNT(*) FROM orders WHERE status = 'available'")->fetchColumn(),
            'activeDeliveries' => (int)db()->query("SELECT COUNT(*) FROM orders WHERE status NOT IN ('available','delivered','cancelled')")->fetchColumn(),
            'revenue' => (float)db()->query("SELECT COALESCE(SUM(total),0) FROM orders WHERE status = 'delivered'")->fetchColumn(),
        ]);
    }

    if ($route === 'admin/users' && $method === 'GET') {
        require_role(['admin']);
        $rows = db()->query('SELECT id, name, email, phone, role, created_at FROM users ORDER BY id DESC LIMIT 100')->fetchAll();
        respond(['users' => array_map('public_user', $rows)]);
    }

    if ($route === 'admin/couriers' && $method === 'GET') {
        require_role(['admin']);
        respond(['couriers' => db()->query('SELECT * FROM couriers ORDER BY rating DESC')->fetchAll()]);
    }

    if ($route === 'admin/stores' && $method === 'GET') {
        require_role(['admin']);
        respond(['stores' => db()->query('SELECT * FROM stores ORDER BY id DESC')->fetchAll()]);
    }

    if ($route === 'couriers' && $method === 'GET') {
        require_auth();
        respond(['couriers' => db()->query('SELECT * FROM couriers ORDER BY rating DESC')->fetchAll()]);
    }

    fail('Not found', 404);
} catch (Throwable $e) {
    respond(['error' => $e->getMessage()], 500);
}

-- Portage multi-role schema (Customer · Driver · Store · Admin · Wallet)
-- Import in phpMyAdmin, then open api/seed.php

SET FOREIGN_KEY_CHECKS = 0;
DROP DATABASE IF EXISTS portage;
CREATE DATABASE portage CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE portage;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(180) NOT NULL UNIQUE,
  phone VARCHAR(40) DEFAULT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('customer','courier','store','admin') NOT NULL DEFAULT 'customer',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE stores (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(60) DEFAULT 'general',
  address VARCHAR(255) NOT NULL,
  phone VARCHAR(40) DEFAULT NULL,
  is_open TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE couriers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED DEFAULT NULL,
  name VARCHAR(120) NOT NULL,
  avatar VARCHAR(8) DEFAULT 'DR',
  vehicle VARCHAR(40) DEFAULT 'bike',
  capacity VARCHAR(20) DEFAULT 'medium',
  rating DECIMAL(3,2) DEFAULT 4.90,
  status ENUM('offline','online','busy') DEFAULT 'offline',
  earnings_today DECIMAL(10,2) DEFAULT 0,
  completed_today INT DEFAULT 0,
  wallet_balance DECIMAL(12,2) DEFAULT 0,
  lifetime_earnings DECIMAL(12,2) DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE addresses (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  label VARCHAR(80) NOT NULL,
  address VARCHAR(255) NOT NULL,
  details VARCHAR(255) DEFAULT NULL,
  type ENUM('home','work','other') DEFAULT 'other',
  is_default TINYINT(1) DEFAULT 0,
  lat DECIMAL(10,7) DEFAULT NULL,
  lng DECIMAL(10,7) DEFAULT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE payment_cards (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  brand VARCHAR(20) NOT NULL DEFAULT 'visa',
  last4 CHAR(4) NOT NULL,
  exp_month TINYINT NOT NULL,
  exp_year SMALLINT NOT NULL,
  holder_name VARCHAR(120) NOT NULL,
  is_default TINYINT(1) DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_id INT UNSIGNED DEFAULT NULL,
  store_id INT UNSIGNED DEFAULT NULL,
  courier_id INT UNSIGNED DEFAULT NULL,
  source ENUM('customer','store') NOT NULL DEFAULT 'customer',
  category VARCHAR(40) NOT NULL,
  size_tier VARCHAR(20) NOT NULL DEFAULT 'small',
  speed VARCHAR(20) NOT NULL DEFAULT 'standard',
  status VARCHAR(40) NOT NULL DEFAULT 'available',
  items_json JSON DEFAULT NULL,
  description TEXT,
  pickup_address VARCHAR(255) NOT NULL,
  dropoff_address VARCHAR(255) NOT NULL,
  customer_name VARCHAR(120) DEFAULT NULL,
  customer_phone VARCHAR(40) DEFAULT NULL,
  distance_km DECIMAL(8,2) DEFAULT 2.80,
  eta_min INT DEFAULT 25,
  base_fee DECIMAL(10,2) DEFAULT 0,
  size_fee DECIMAL(10,2) DEFAULT 0,
  distance_fee DECIMAL(10,2) DEFAULT 0,
  speed_surcharge DECIMAL(10,2) DEFAULT 0,
  service_fee DECIMAL(10,2) DEFAULT 1.49,
  promo_discount DECIMAL(10,2) DEFAULT 0,
  total DECIMAL(10,2) NOT NULL DEFAULT 0,
  courier_payout DECIMAL(10,2) DEFAULT 0,
  leave_at_door TINYINT(1) DEFAULT 0,
  contactless TINYINT(1) DEFAULT 0,
  delivery_notes TEXT,
  rating TINYINT DEFAULT NULL,
  tip DECIMAL(10,2) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE SET NULL,
  FOREIGN KEY (courier_id) REFERENCES couriers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE order_events (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL,
  status VARCHAR(40) NOT NULL,
  note VARCHAR(255) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Wallet tables AFTER orders (FK needs orders.id to exist)
CREATE TABLE wallet_transactions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  courier_id INT UNSIGNED NOT NULL,
  order_id INT UNSIGNED DEFAULT NULL,
  type ENUM('delivery','tip','bonus','payout','adjustment') NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  balance_after DECIMAL(12,2) NOT NULL,
  description VARCHAR(255) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (courier_id) REFERENCES couriers(id) ON DELETE CASCADE,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE payout_requests (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  courier_id INT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  method VARCHAR(40) DEFAULT 'bank',
  account_details VARCHAR(255) DEFAULT NULL,
  status ENUM('pending','approved','paid','rejected') DEFAULT 'pending',
  admin_note VARCHAR(255) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  processed_at TIMESTAMP NULL DEFAULT NULL,
  FOREIGN KEY (courier_id) REFERENCES couriers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Demo users (passwords set by api/seed.php → demo123)
INSERT INTO users (id, name, email, phone, password_hash, role) VALUES
(1, 'Alex Rivera', 'alex@portage.app', '+1 415 555 0199', '$2y$10$placeholderplaceholderplaceholder', 'customer'),
(2, 'Marcus Chen', 'marcus@portage.app', '+1 415 555 0142', '$2y$10$placeholderplaceholderplaceholder', 'courier'),
(3, 'Harbor Kitchen', 'store@portage.app', '+1 415 555 0200', '$2y$10$placeholderplaceholderplaceholder', 'store'),
(4, 'Portage Admin', 'admin@portage.app', NULL, '$2y$10$placeholderplaceholderplaceholder', 'admin');

INSERT INTO stores (user_id, name, category, address, phone, is_open) VALUES
(3, 'Harbor Kitchen', 'food', '450 Mission St, San Francisco, CA 94105', '+1 415 555 0200', 1);

INSERT INTO couriers (user_id, name, avatar, vehicle, capacity, rating, status, earnings_today, completed_today, wallet_balance, lifetime_earnings) VALUES
(2, 'Marcus Chen', 'MC', 'bike', 'medium', 4.92, 'offline', 0, 0, 0, 0),
(NULL, 'Aisha Patel', 'AP', 'scooter', 'medium', 4.98, 'online', 112.80, 14, 112.80, 2100.00),
(NULL, 'Maya Berg', 'MB', 'car', 'large', 4.99, 'online', 145.60, 16, 145.60, 5200.00),
(NULL, 'Diego Ruiz', 'DR', 'car', 'large', 4.85, 'online', 94.20, 9, 94.20, 980.00);

INSERT INTO addresses (user_id, label, address, details, type, is_default, lat, lng) VALUES
(1, 'Home', '214 Valencia St, San Francisco, CA 94103', 'Apt 4B', 'home', 1, 37.7680000, -122.4220000),
(1, 'Work', '1 Market St, San Francisco, CA 94105', 'Floor 12', 'work', 0, 37.7930000, -122.3950000);

INSERT INTO payment_cards (user_id, brand, last4, exp_month, exp_year, holder_name, is_default) VALUES
(1, 'visa', '4242', 9, 2028, 'Alex Rivera', 1);

# Portage (XAMPP) — Customer · Driver · Store · Admin

## Setup

1. Start **Apache** + **MySQL** in XAMPP  
2. Copy to `C:\xampp\htdocs\portage-xampp\`  
3. phpMyAdmin → **Import** → `database.sql`  
4. Open once: `http://localhost/portage-xampp/api/seed.php`  
5. App: `http://localhost/portage-xampp/`

## Login flow

1. **Pick a role** (Customer / Driver / Store / Admin)  
2. **Login page** appears with email + password  
3. Sign in (demo password: **`demo123`**)

| Role | Email |
|------|--------|
| Customer | alex@portage.app |
| Driver | marcus@portage.app |
| Store | store@portage.app |
| Admin | admin@portage.app |

## If you see “Unauthorized”

1. Re-import `database.sql` and open `api/seed.php` again  
2. Hard refresh the browser (Ctrl+F5)  
3. Ensure `api/.htaccess` exists (lets Apache pass the auth token)  
4. Confirm Apache + MySQL are green in XAMPP  

The app sends both `Authorization` and `X-Auth-Token` headers so XAMPP can authenticate reliably.

# RepairTrack API

Base URL: `http://localhost:4000/api/v1` · JSON in and out · protected routes need `Authorization: Bearer <accessToken>`.

Errors always look like:

```json
{ "error": { "code": "BAD_REQUEST", "message": "Please check the highlighted fields.", "details": { "fields": { "phone": "Enter a valid phone number, e.g. 03001234567." } } } }
```

| Code | HTTP | Meaning |
| --- | --- | --- |
| BAD_REQUEST | 400 | Validation failed or a business rule was broken; `details.fields` lists each field |
| UNAUTHORIZED | 401 | Missing, expired or invalid token, or wrong login |
| FORBIDDEN | 403 | Signed in but not allowed (role or shop) |
| PASSWORD_CHANGE_REQUIRED | 403 | Admin-set password: only `/auth/me` and `/auth/change-password` work until it is changed |
| NOT_FOUND | 404 | No such record (or it belongs to another shop) or route |
| CONFLICT | 409 | Duplicate shop, phone or email; `details.fields` says which |
| TOO_MANY_REQUESTS | 429 | Rate limit hit |

Phone numbers are stored in international E.164 format, e.g. `+923001234567`. The apps send this format after the user picks a country.
Numbers are checked with that country's rules (libphonenumber-js, full metadata): **people's phones must be mobile numbers** (staff, shop admin),
**shop phones** may be mobile or landline. A number without a country code (`0300 1234567`) is read as Pakistan (`DEFAULT_PHONE_COUNTRY` in `.env`).
Emails are stored in lower case. Passwords: at least 8 characters with a letter and a number.

## Health

`GET /health` → `{ "status": "ok", "database": "up" }`

## Auth

| Method | Path | Who | Body | Returns |
| --- | --- | --- | --- | --- |
| POST | `/auth/login` | anyone | `{ identifier, password }` (phone or email) | `{ accessToken, refreshToken, user, memberships, activeShop }` — `activeShop.roles` e.g. `["SHOP_ADMIN","FRONT_DESK","TECHNICIAN"]`, `activeShop.isAdmin` |
| POST | `/auth/refresh` | anyone | `{ refreshToken }` | New session; old refresh token revoked |
| POST | `/auth/logout` | anyone | `{ refreshToken }` | 204 |
| GET | `/auth/me` | signed in | | `{ user, memberships, activeShop }` |
| POST | `/auth/change-password` | signed in | `{ currentPassword, newPassword }` | New session; other devices signed out |
| POST | `/auth/forgot-password` | anyone | `{ identifier }` | Same message whether or not the account exists; in development also `devResetLink` |
| POST | `/auth/reset-password` | anyone | `{ token, newPassword }` | Message; link works once, 30 minutes; all sessions end |

`user.mustChangePassword` is `true` for accounts with an admin-set temporary password.

## Shops

| Method | Path | Who | Body | Returns |
| --- | --- | --- | --- | --- |
| POST | `/shops/register` | anyone | `{ shop: {name, phone, email, address, city, businessRegNo?}, admin: {fullName, phone, email?, password}, alsoTechnician? }` | 201 + session + `shop` |
| POST | `/shops` | signed in (no shop yet) | `{ shop: {...}, alsoTechnician? }` | 201 + session + `shop` |
| GET | `/shops/me` | any staff | | Shop details + `staffCount` |
| PATCH | `/shops/me` | Shop admin | any of the shop fields | Updated shop |
| POST | `/shops/me/transfer-admin` | Shop admin | `{ newAdminMemberId, password, after }` — `after`: `FRONT_DESK`, `TECHNICIAN`, `BOTH` or `LEAVE` | Old admin's new session + `newAdmin` |

Registration runs in one transaction (shop + admin user + SHOP_ADMIN membership). Duplicate checks:
same phone, email, registration number, or same name in the same city (ignoring case and spaces) → 409 with field errors such as `shop.phone`.

## Staff

| Method | Path | Who | Body / query | Returns |
| --- | --- | --- | --- | --- |
| GET | `/staff?role=TECHNICIAN&status=active` | Shop admin, Front desk | `role`: SHOP_ADMIN, FRONT_DESK, TECHNICIAN · `status`: active, inactive, all | List of staff, each with `roles` and `isAdmin` |
| POST | `/staff` | Shop admin | `{ fullName, phone, email?, roles, password }` — `roles`: `["FRONT_DESK"]`, `["TECHNICIAN"]` or both | 201 + staff member (`mustChangePassword: true`) |
| PATCH | `/staff/:memberId` | Shop admin | any of `{ fullName, phone, email, roles, isActive }` | Updated staff member |
| POST | `/staff/:memberId/reset-password` | Shop admin | `{ newPassword }` | Message; member must change it at next sign-in |

Roles: every shop has **exactly one admin** (`shops.primary_admin_id`); the admin can do everything front desk can, and can also work as technician (`roles: ["TECHNICIAN"]` on their own member, `[]` to stop). Staff are front desk, technician, or both, and need at least one. `SHOP_ADMIN` can never be given through `/staff`; only `/shops/me/transfer-admin` changes the admin (password required; the new admin must be active and have set their own password). The admin cannot be deactivated, and nobody can deactivate themselves. Deactivating someone signs them out of the shop at once. Every change is written to `audit_logs` with old and new values.

## Coming next

| Milestone | Endpoints |
| --- | --- |
| 30% | `/customers`, `/tickets` (create, list, search, get, edit, cancel), `/tickets/:id/photos`, `/tickets/:id/qr` |
| 40% | `/tickets/:id/status`, `/tickets/:id/assign`, `/tickets/:id/notes`, `/tickets/:id/return`, `/tickets/:id/guest-link`, `GET /track/:token` |

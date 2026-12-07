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
| GET | `/staff?role=TECHNICIAN&status=active` | Shop admin, Front desk | `role`: FRONT_DESK (front desk only), TECHNICIAN (technician only), BOTH, SHOP_ADMIN · `status`: active, inactive, all | List of staff, each with `roles` and `isAdmin` |
| POST | `/staff` | Shop admin | `{ fullName, phone, email?, roles, password }` — `roles`: `["FRONT_DESK"]`, `["TECHNICIAN"]` or both | 201 + staff member (`mustChangePassword: true`) |
| PATCH | `/staff/:memberId` | Shop admin | any of `{ fullName, phone, email, roles, isActive }` | Updated staff member |
| POST | `/staff/:memberId/reset-password` | Shop admin | `{ newPassword }` | Message; member must change it at next sign-in |

Roles: every shop has **exactly one admin** (`shops.primary_admin_id`); the admin can do everything front desk can, and can also work as technician (`roles: ["TECHNICIAN"]` on their own member, `[]` to stop). Staff are front desk, technician, or both, and need at least one. `SHOP_ADMIN` can never be given through `/staff`; only `/shops/me/transfer-admin` changes the admin (password required; the new admin must be active and have set their own password). The admin cannot be deactivated, and nobody can deactivate themselves. Deactivating someone signs them out of the shop at once. Every change is written to `audit_logs` with old and new values.

## Customers

| Method | Path | Who | Body / query | Returns |
| --- | --- | --- | --- | --- |
| GET | `/customers/lookup?phone=03331112223` | Front desk | `phone` | `{ customer \| null, recentTickets }`: used to auto-fill a returning customer at the counter |
| GET | `/customers?q=&page=1&pageSize=20` | Front desk | `q` matches name or phone | Paged list |
| PATCH | `/customers/:id` | Front desk | `{ fullName?, email? }` | Updated customer (audited) |

Customers belong to one shop and are unique by phone inside it. They are created automatically when a ticket is booked.

## Tickets

Technician-only users see **only tickets assigned to them**. Shop admin and front desk see every ticket in the shop.

| Method | Path | Who | Body / query | Returns |
| --- | --- | --- | --- | --- |
| GET | `/tickets/stats` | All staff | | `{ total, open, closed, receivedToday, byStatus }` |
| GET | `/tickets?q=&status=OPEN&priority=&page=&pageSize=` | All staff | `q`: reference, brand, model, IMEI, customer name or phone · `status`: OPEN, CLOSED or one status | Paged list |
| POST | `/tickets` | Front desk | `{ customer:{ phone, fullName, email? }, device:{ type, brand, model, serialNumber? }, reportedIssue, intakeCondition?, accessories?, priority? }` | 201 + `{ ticket, tracking:{ url, qrDataUrl, expiresAt } }` |
| GET | `/tickets/:id` | All staff | | Ticket with customer, photos, history, `version`, `isClosed`, `canCancel` |
| PATCH | `/tickets/:id` | Front desk | `{ version, device?, reportedIssue?, intakeCondition?, accessories?, priority? }` | Updated ticket; 409 `VERSION_CONFLICT` if someone saved first |
| POST | `/tickets/:id/cancel` | Front desk | `{ reason, version }` | Cancelled ticket (only from Received, Diagnosing, Awaiting approval) |
| POST | `/tickets/:id/tracking-link` | Front desk | | New `{ url, qrDataUrl, expiresAt }`; the old link stops working |
| POST | `/tickets/:id/photos` | Front desk | multipart, field `photos` (JPEG, PNG or WebP, up to 5 per upload, 10 per ticket, 5 MB each) | Added photos |
| GET | `/tickets/:id/photos/:photoId` | All staff who can see the ticket | | The image file (private, needs the token) |
| DELETE | `/tickets/:id/photos/:photoId` | Front desk | | 204 |

The tracking token is stored only as a SHA-256 hash; the QR code and link are valid for 180 days. Photos are saved in `backend/uploads/<shopId>/<ticketId>/` and checked by their file bytes, not their name.

## Repair work (Milestone 4)

**Roles.** The shop admin manages staff and shop details, sees every ticket (read-only) and can close a ticket that has a problem. All other ticket work needs a work role: front desk for counter work, technician for repairs. The admin can also be front desk, technician or both (set on the Staff page, or when registering the shop with `alsoFrontDesk` / `alsoTechnician`).

Every change sends the ticket `version` it loaded; a 409 `VERSION_CONFLICT` means someone saved first. The ticket detail includes `actions`, the steps the signed-in user may take now, so the apps only show allowed buttons.

| Method | Path | Who | Body | Returns |
| --- | --- | --- | --- | --- |
| GET | `/tickets/technicians` | Front desk | | Active staff with the Technician role and their open ticket count |
| POST | `/tickets/:id/assign` | Front desk | `{ technicianId \| null, version }` | Ticket; assignment history kept. Removing the technician is only allowed while Received |
| POST | `/tickets/:id/status` | See rules below | `{ to, message?, version, testReport? }` | Ticket. `message` is shown to the customer; required for Unrepairable. Leaving Quality check needs `testReport`: the technician's own text (what was tested and found) |
| POST | `/tickets/:id/notes` | All staff who can see the ticket | `{ kind: DIAGNOSIS \| REPAIR \| INTERNAL, body, timeSpentMinutes?, partsRequired? }` | 201. Diagnosis and repair notes: assigned technician or admin only. Notes are never shown to customers |
| POST | `/tickets/:id/assignment/respond` | Assigned technician | `{ accept, reason?, version }` | Accept or decline the job; declining needs a reason and removes the technician, front desk reassigns |
| POST | `/tickets/:id/approval/messages` | Front desk, assigned technician | `{ body }` | Reply in the customer's approval conversation (only while the request is open) |
| POST | `/tickets/:id/admin-close` | Shop admin | `{ reason, version }` | Closes a ticket that has a problem, from any open status. Ends as Cancelled; the reason is shown to the customer |
| POST | `/tickets/:id/return` | Front desk | `{ version }` | Records that a Cancelled or Unrepairable device was handed back |

`GET /tickets` also takes `technician=none` (not assigned), `technician=me`, or a technician's id.

### Status rules

| From | Can move to |
| --- | --- |
| Received | Diagnosing |
| Diagnosing | Awaiting approval, Awaiting parts, Repairing, Unrepairable |
| Awaiting approval | Only the customer answers (tracking page): approve → Repairing, decline → Cancelled |
| Awaiting parts | The customer confirms the parts are provided (tracking page) → Diagnosing; the technician can mark Unrepairable |
| Repairing | Quality check, Ready for pickup, Awaiting parts, Unrepairable |
| Quality check | Ready for pickup (test passed); Repairing, Diagnosing or Unrepairable (test failed). Needs the technician's test report |
| Ready for pickup | Completed (also records the device return) |

- Repair steps need a technician assigned, and are done by the **assigned technician** only.
- From Awaiting approval, **front desk** may also record the customer's answer.
- **Completed** (handing the device over) is done by front desk.
- **Test report (leaving Quality check):** the technician writes what was tested and found. Ready for pickup saves it as Passed; back to Repairing or Diagnosing, or Unrepairable, saves it as Failed. Reports are saved in `quality_checks`, shown on the ticket as `qualityChecks`, and never shown to the customer.
- **Awaiting approval** needs `approval: { title, details?, estimatedCost }` (`estimatedCost` is required, whole rupees, 0 allowed): exactly what the customer is asked to approve. Only the customer answers, on the tracking page.
- **Awaiting parts** needs `parts: { list, details? }`: the parts the customer must provide. When the customer confirms, the ticket goes back to Diagnosing.
- The ticket shows `approval`: the latest request to the customer (`kind` APPROVAL or PARTS) with its conversation. Cancelling or another step withdraws an open request.
- **Accepting jobs:** after assignment the technician accepts or declines (`assignmentStatus` PENDING → ACCEPTED). Repair steps need ACCEPTED. A shop's only technician is accepted at once.
- **Cancelled** has its own endpoint (`/cancel`), allowed while Received, Diagnosing or Awaiting approval.

## Customer tracking (public)

| Method | Path | Who | Returns |
| --- | --- | --- | --- |
| GET | `/track/:token` | Anyone with the link (no sign-in; 120 requests per 15 minutes per address) | `{ shop, ticket, timeline, linkExpiresAt }` |

Shows the shop's contact details, the device (no serial/IMEI), the problem the customer reported, the status and the status timeline with messages. Never shows notes, staff names, the customer's phone or email, photos or other tickets. A wrong, replaced or expired link answers 404 `TRACKING_LINK_INVALID`. The answer also has `approval`: the latest approval request and its conversation (messages from `YOU` or `SHOP`, no staff names).

| Method | Path | Body | Does |
| --- | --- | --- | --- |
| POST | `/track/:token/approval/approve` | | The customer approves: the ticket moves to Repairing |
| POST | `/track/:token/approval/decline` | `{ reason? }` | The customer declines: the ticket is Cancelled and the device is ready to collect |
| POST | `/track/:token/parts/provided` | | The customer confirms they provided the requested parts: the ticket goes back to Diagnosing |
| POST | `/track/:token/approval/messages` | `{ body }` | The customer writes to the shop about the request (max 30 per request) |

These three are limited to 30 requests per 15 minutes per address, and only work while the ticket is Awaiting approval (or Awaiting parts, for parts and messages).

## Coming next

| Milestone | Endpoints |
| --- | --- |
| 50% | Mobile app ticket screens (same endpoints) |

## Changes on 7 Dec 2026

- **Device types:** `TELEVISION`, `AUDIO`, `CAMERA` and `PRINTER` are accepted (migration `20261207200000_more_device_types`).
- **Editing a ticket** (`PATCH /tickets/:id`) works only while the ticket is **Received**. Once the technician starts diagnosis, the server answers 400 and `actions.canEdit` is false; add a note instead.
- **Approval requests** must include `estimatedCost` (0 allowed).
- **Staff filter** `role` groups do not overlap: FRONT_DESK = front desk only, TECHNICIAN = technician only, BOTH = both.

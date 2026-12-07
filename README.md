# RepairTrack

Multi-platform repair ticket and customer tracking system for device repair shops (Final Year Project).

| Folder | What it is | Tech |
| --- | --- | --- |
| `backend/` | REST API | Node.js, Express, PostgreSQL, Prisma 7 |
| `web/` | Staff web app (later also guest tracking, customer and platform-owner pages) | React, Vite, Tailwind CSS |
| `mobile/` | Android / iOS app for staff (later also customers) | React Native, Expo |

## Progress

- [x] **10%: Foundation** (repo, database schema, seed data, auth API, web login, mobile login)
- [x] **20%: Shops and staff** (shop registration with duplicate checks, login by phone or email, staff management, roles, shop settings, password change and reset, automated API tests)
- [x] **30%: Customers and ticket intake** (book a repair at the counter, returning-customer lookup, photos, printable receipt with QR tracking code, ticket list and search, edit with conflict check, cancel, dashboard numbers)
- [x] **40%: Repair workflow** (assign technicians, status steps with rules, notes, device return, customer tracking page behind the QR code)
- [x] **50%: Mobile app with every web page** (account, dashboard, tickets, ticket workflow, receipt and QR, new ticket with camera photos, staff, shop settings) and end-to-end demo

## First-time setup on Windows

You need: **Node.js 22 LTS**, **PostgreSQL 16 or 17** (with pgAdmin), **Git**, and **Expo Go** on your phone.

### 1. Database

Open **pgAdmin** → log in → right-click **Databases** → **Create → Database** → name: `repair_tracking` → Save.

### 2. Backend (API)

Open a Command Prompt in the project folder:

```bat
cd backend
copy .env.example .env
notepad .env
```

In Notepad, set `DB_PASSWORD=` to your PostgreSQL password, save and close. Then:

```bat
npm install
npx prisma migrate dev --name init
npm run db:seed
npm run dev
```

- `npm install` also runs `prisma generate` (creates the Prisma Client).
- `prisma migrate dev --name init` creates `prisma/migrations/..._init/migration.sql` and builds all tables. Run it only the **first time**; later schema changes get their own name, e.g. `--name add_inventory`.
- The first Prisma command downloads Prisma's engine, so you need internet for it.

Open http://localhost:4000/api/v1/health. You should see `"database":"up"`.
Leave this window open while you work.

### 3. Web app

Open a **second** Command Prompt in the project folder:

```bat
cd web
copy .env.example .env
npm install
npm run dev
```

Open http://localhost:5173 and sign in with a demo account below.

### 4. Mobile app

Open a **third** Command Prompt in the project folder:

```bat
cd mobile
npm install
npx expo start
```

Scan the QR code with **Expo Go** (Android) or the **Camera app** (iPhone). Your phone must be on the **same Wi-Fi** as the PC.
The app finds the API automatically using your PC's IP address.

The phone app has **every page of the web app**, with the same rules (Milestone 5). Only the platform differs:

- **Account:** sign in, register a shop, forgot / reset password, change password.
- **Dashboard** with the same cards, counts and latest tickets, and a menu (☰) with the same items as the web sidebar.
- **Tickets:** search and the same filters (status, priority, technician), every ticket action, receipt with QR code (print or save as PDF from the phone).
- **New ticket** with photos from the camera or gallery.
- **Staff** and **Shop settings** (including Change shop admin) for the shop admin.

The customer tracking page stays a web page: customers scan the QR code with any phone camera and it opens in their browser, no app needed.

To try the app without a phone, press `w` in the Expo window (or run `npx expo start --web`): it opens in the browser at http://localhost:8081.

If the phone cannot reach the API, allow Node.js through **Windows Defender Firewall** (Private networks) when Windows asks, or run once as admin:

```bat
netsh advfirewall firewall add rule name="RepairTrack API" dir=in action=allow protocol=TCP localport=4000
```

## Demo accounts

Sign in with the phone number (pick Pakistan, then type `3001234567`) **or** the email. All passwords: `Password@123`

| Phone | Email | Role | Shop |
| --- | --- | --- | --- |
| +92 300 1234567 | admin@citymobile.pk | Shop admin | City Mobile Repair |
| +92 300 7654321 | desk@citymobile.pk | Front desk | City Mobile Repair |
| +92 311 1234567 | tech@citymobile.pk | Technician | City Mobile Repair |
| +92 321 1234567 | admin@fixitlab.pk | Shop admin + Technician (small shop) | FixIt Lab |
| (see seed) | owner@repairtrack.app | Platform owner | (none) |

## Updating after pulling a new milestone

When a milestone changes the database schema, run this once in `backend/`:

```bat
npm install
npx prisma migrate dev --name <milestone name>
```

Milestone 2 used `--name milestone2_staff_and_passwords`. A migration that is already in the folder (like `..._phones_international`) is applied by the same command. Prisma compares the schema with your database, writes a new migration file and applies it. Your existing data stays.

## Useful commands (in `backend/`)

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the API with auto-restart |
| `npm run db:migrate` | Apply schema changes (`prisma migrate dev`) |
| `npm run db:seed` | Reset demo data |
| `npm run db:reset` | Drop everything, re-run all migrations and the seed |
| `npm run db:studio` | Open Prisma Studio to browse the data in your browser |
| `npm test` | Run the automated API tests (server does not need to be running; test data is cleaned up afterwards) |

## API so far

Base URL: `http://localhost:4000/api/v1`. See `docs/API.md`.

## Working with Git

One branch per milestone, merged into `main` through a pull request on GitHub:

```bat
git checkout main
git pull
git checkout -b <milestone branch>
REM ...work...
git add .
git commit -m "Milestone N: ..."
git push -u origin <milestone branch>
```

See also `docs/SRS-CHANGES.md` for requirements added or changed during development.

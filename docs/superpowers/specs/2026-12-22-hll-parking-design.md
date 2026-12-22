# HLL Parking: design

Date: 2026-12-22. Status: awaiting approval.

## Intent and why

Cars park on the street outside the office with no gantry. They double-park and block each other in. A blocked driver needs to reach the owner of the blocking car in seconds, usually from a phone, standing next to the car.

HLL Parking is a shared online directory. Car owners register a car (first name, plate, color, handphone). Anyone blocked searches by plate or color and sees the owner's first name and handphone, with a tap-to-call button.

## Goals

- Open link, no login: `hll-parking.vercel.app` (name subject to availability; custom domain can be added later).
- Phone-first UI. Search is fast and forgiving ("sba 1234 z" finds SBA1234Z; partial plates work; color search works).
- Registration takes under 30 seconds.
- Owners can remove their own entry by typing their plate.
- Admin page for maintenance, behind an admin passcode.
- Admin can switch on a shared access code (off by default) that visitors must enter before searching or seeing numbers.
- Data stored in a real database (Postgres).

## Non-goals

- No notifications, SMS or messaging inside the app. Calling is via the phone's dialer (`tel:` link).
- No user accounts, no per-user passwords.
- No photos, no parking-spot locations, no history or analytics.
- No multi-site support (one office only).

## Anti-goals (failure even if it technically works)

- Phone numbers exposed in page source or an API response to people who should not have them (relevant when access code is on).
- Admin passcode or access code stored in front-end code.
- A prank removing entries permanently with no way back.
- A slow or fiddly search on a phone while someone is waiting at their car.

## Constraints

- Hosting on Vercel; database is Neon Postgres via the Vercel Marketplace. The owner of the office needs to log into Vercel and approve the database; this cannot be done on their behalf.
- Keep the stack small: static HTML/CSS/JS front end plus Vercel serverless functions in Node. No front-end framework or build step (matches the style of the existing to-do board in this repo, but this is a separate project in its own folder `hll-parking/`; the to-do board is not touched).
- Phone numbers are personal data. The privacy notice on the register form says the first name, plate, color and phone are visible to anyone with the link.

## Approaches considered

- **A. Vercel plus Neon Postgres plus serverless functions (chosen).** Real database, proper link, access checks happen on the server.
- B. Single HTML page talking straight to Supabase or Firebase. Less code, but a second account, and the access code is hard to enforce because the page holds the database access.
- C. Claude-hosted page with built-in database. Quickest, but the link is a claude.ai address, not "HLL parking".

The owner chose A.

## Decisions made by the owner

1. Open link. Anyone with the URL can search and see names and phone numbers.
2. A shared access code is kept as an admin-controlled setting: off by default, admin can turn it on and change it later.
3. Owner removes their own entry by entering their car plate as the passcode.
4. A separate admin passcode opens the admin page for maintenance.

## Behavior

### Screens

1. **Search (home).** Big search box ("Plate or color"), quick color chips, results as cards: plate (large), color swatch plus name, first name, phone, **Call** button. Empty search shows a hint, not the whole list. No results shows "No match. Not registered yet?" with a Register link. Buttons: Register my car, Remove my car.
2. **Register.** First name, plate, color (dropdown with about 12 common colors plus Other), handphone. Validation inline. Success screen confirms and offers "Search".
3. **Remove my car.** Type plate, confirm. Entry becomes hidden (soft-removed), not erased.
4. **Access code gate (only when the admin switches it on).** One field; after the right code the browser remembers it for the session.
5. **Admin (`/admin`).** Admin passcode gate. Table of all entries including removed ones. Actions: edit, remove, restore, delete permanently, export CSV. Settings: turn shared access code on/off and set or change it.

### Rules

- **Plate normalization:** uppercase, spaces and dashes stripped. Stored, compared and displayed in that normalized form (for example `SBA1234Z`).
- **One active entry per plate.** Registering a plate already active is rejected with a message pointing to Remove. A plate that was removed can be registered again.
- **Phone:** Singapore handphone: 8 digits starting with 8 or 9, optional +65 prefix; stored as 8 digits, shown as `9123 4567`. (Builder call; change if owners are not all in Singapore.)
- **First name:** 1 to 40 characters, no digits-only.
- **Color:** from the list, or Other with free text up to 20 characters.
- **Search:** case and space insensitive. Matches plate substring or color. Results capped at 20, active entries only, ordered by best match then newest.
- **Abuse limits:** rate limit per IP on Remove, admin login, access code attempts and registration (for example 10 per 10 minutes). Plates are public by nature, so Remove does not hide whether a plate exists.
- **Soft removal:** removed entries are hidden from search and can be restored by the admin.

### Data

`cars`: id, first_name, plate (normalized), color, phone (8 digits), created_at, removed_at (null when active). Partial unique index on plate where removed_at is null.

`settings`: key, value. Keys: `access_code_enabled` (boolean), `access_code_hash`.

Admin passcode: environment variable `ADMIN_PASSCODE` set in Vercel, never in code or the database.

### API (serverless functions under `/api`)

- `GET /api/search?q=` returns matching active cars (requires access code cookie only if enabled).
- `POST /api/cars` registers.
- `POST /api/remove` removes by plate.
- `POST /api/access` checks the shared code, sets a cookie.
- `POST /api/admin/login`, `GET /api/admin/cars`, `PATCH`/`DELETE /api/admin/cars/:id`, `POST /api/admin/restore`, `GET /api/admin/export`, `GET`/`PUT /api/admin/settings`. Admin routes require a signed admin cookie.

All validation is repeated on the server; the page's checks are only for convenience.

## What the builder decides

Visual styling, exact color list, wording, file layout, rate-limit library or hand-rolled counter, how the admin cookie is signed.

## Deliverables, in order

1. This design, approved.
2. Implementation plan (separate document).
3. The "prompt for the app": a self-contained build prompt that can be reused to recreate it.
4. A clickable preview with fake cars (single HTML file, no server, nothing saved) for the owner to review the look and flow before any real build.
5. The real app, after the preview is approved; then deployment steps needing the owner's Vercel login.

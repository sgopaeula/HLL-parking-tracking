# HLL Parking: app prompt

Paste this into Claude Code to recreate the app from scratch.

---

Build "HLL Parking", a small web app that helps drivers find who owns a car that is blocking them in. Cars park on the street outside our office, there is no gantry, and cars often double-park.

**What it does**
- Car owners register: first name, car plate, car color, handphone number.
- A blocked driver opens the link on their phone, types a plate (or part of one) or a color, and sees matching cars as cards: plate, color, owner's first name, phone number, and a big Call button (`tel:` link).
- Owners can remove their own entry by typing their plate on a "Remove my car" screen. Removal is soft: the entry is hidden and the admin can restore it.
- An admin page at `/admin`, behind an admin passcode, lists all entries (including removed ones) and lets the admin edit, remove, restore, permanently delete, export CSV, and turn a shared office access code on or off (off by default; when on, visitors must enter it before searching).

**Rules**
- Link is open: no login. Link name "HLL Parking".
- Plate normalized to uppercase with no spaces or dashes. One active entry per plate.
- Phone: Singapore handphone, 8 digits starting 8 or 9, optional +65. Display as `9123 4567`.
- Search ignores case and spaces, matches plate fragments and colors, caps at 20 results, shows nothing for an empty search.
- First name 1 to 40 characters. Color from a list of about 12 plus Other.
- Rate limit register, remove, access code and admin login to 10 attempts per 10 minutes per IP.
- Never put the admin passcode or access code in front-end code. Render all user text with `textContent`.
- Phone-first, large tap targets, fast.

**Tech**
- Static HTML/CSS/JS in `public/`, Vercel serverless functions in `api/`, Neon Postgres (`cars` and `settings` tables, partial unique index on active plates).
- Env vars: `DATABASE_URL`, `ADMIN_PASSCODE`, `SESSION_SECRET`.
- Node built-in test runner with in-memory PGlite for tests; no front-end framework or build step.

**Process**
- First build a clickable preview with fake data and wait for my approval of the look.
- Then build test-first: validation, database, security helpers, public API, admin API, front ends.
- Full design: `docs/superpowers/specs/2026-12-22-hll-parking-design.md`. Plan: `docs/superpowers/plans/2026-12-22-hll-parking.md`.

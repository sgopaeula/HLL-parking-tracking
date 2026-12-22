# HLL Parking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build HLL Parking, an open online directory where office car owners register a car and blocked drivers search by plate or color to call the owner.

**Architecture:** Static HTML/CSS/JS front end in `hll-parking/public/` plus Vercel serverless functions in `hll-parking/api/`, backed by Neon Postgres. Pure validation lives in one library; every function validates again on the server. Tests use Node's built-in test runner and an in-memory Postgres (PGlite), so no cloud account is needed until deployment.

**Tech Stack:** Node 20+, Vercel Functions, `@neondatabase/serverless`, `@electric-sql/pglite` (dev only), `node:test`. No front-end framework, no build step.

**Spec:** `docs/superpowers/specs/2026-12-22-hll-parking-design.md`

## Global Constraints

- New project in `hll-parking/`; the existing to-do board (`index.html`, `PLAN.md`, `CLAUDE.md`) is not modified.
- Link name: "HLL Parking" (Vercel project `hll-parking`).
- Open link, no login. Shared access code is OFF by default; admin can turn it on and change it.
- Plate normalized: uppercase, spaces and dashes stripped (`SBA1234Z`). One active entry per plate (partial unique index where `removed_at IS NULL`).
- Phone: Singapore handphone, 8 digits starting with 8 or 9, optional `+65`; stored as 8 digits, shown as `9123 4567`.
- First name 1 to 40 chars, not digits-only. Color from the list or Other (max 20 chars). Search results capped at 20, active entries only.
- Owner removal by typing the plate; removal is soft (`removed_at`), admin can restore.
- Admin passcode only in env var `ADMIN_PASSCODE`; cookie signing key in env var `SESSION_SECRET`. Neither appears in code, the page, or the database.
- Rate limit per IP: 10 attempts per 10 minutes on register, remove, access code and admin login.
- All user text rendered with `textContent`, never `innerHTML`.
- Do not commit or push unless the user asks; commit steps below are for when they have.

## Review Focus

- Search text containing `%`, `_`, quotes or a very long string: treated as plain text, never as a pattern or SQL.
- Plate typed as `sba-1234 z` or lowercase: matches `SBA1234Z` everywhere (search, register, remove).
- Phone typed as `+65 9123 4567` or `9123-4567`: accepted and stored as `91234567`; `71234567` and `1234` rejected.
- Re-registering a plate after removal works; registering an active plate gives a clear 409, including when two requests arrive together.
- Access code ON: `/api/search` returns 401 with no car data until the code is entered.
- First name like `<img src=x onerror=alert(1)>`: shown as text, harmless.
- Tampered or missing admin cookie: every `/api/admin/*` route returns 401.
- Empty search: no results and no full-list leak.

---

### Task 1: Clickable preview (throwaway)

**Files:**
- Create: `hll-parking/preview/preview.html` (single file, inline CSS/JS, fake data in memory)

**Interfaces:**
- Consumes: nothing.
- Produces: the look and flow the user approves; later front-end tasks copy its styling and wording.

- [ ] **Step 1:** Build the file with the five screens from the spec (Search, Register, Remove, Access gate toggle, Admin). Phone-width layout first. Ten fake cars (mixed colors, one removed). Search, register, remove and admin actions work on the in-memory list only, nothing saved. A small banner reads "Preview: sample data, nothing is saved".
- [ ] **Step 2:** Open it in the browser pane at phone width and desktop width; check every screen is reachable and search "white" and "sba 12" behave.
- [ ] **Step 3: STOP.** Show the user and get approval of the look before Task 2. Apply their changes to the preview only.

### Task 2: Project scaffold and validation library

**Files:**
- Create: `hll-parking/package.json`, `hll-parking/vercel.json`, `hll-parking/api/_lib/validate.js`, `hll-parking/tests/validate.test.js`

**Interfaces:**
- Produces from `validate.js`:
  - `normalizePlate(s: string): string`
  - `isValidPlate(p: string): boolean` (2 to 10 chars, letters and digits only)
  - `parsePhone(s: string): string | null` (8 digits or null)
  - `formatPhone(p: string): string` (`"9123 4567"`)
  - `validateCar(input: {firstName, plate, color, phone}): { ok: true, value: {firstName, plate, color, phone} } | { ok: false, errors: Record<string,string> }`
  - `COLORS: string[]` (about 12 common colors plus `"Other"`)
  - `escapeLike(s: string): string` (escapes `\`, `%`, `_`)

- [ ] **Step 1:** Write failing tests in `validate.test.js`: `normalizePlate("sba-1234 z") === "SBA1234Z"`; `parsePhone("+65 9123 4567") === "91234567"`; `parsePhone("71234567") === null`; `parsePhone("1234") === null`; `validateCar` rejects digits-only first name and a 41-char name; `escapeLike("50%_x") === "50\\%\\_x"`.
- [ ] **Step 2:** Run `node --test hll-parking/tests` → fails (module missing).
- [ ] **Step 3:** Implement `validate.js` per the signatures above; `package.json` has `"test": "node --test tests"`, `"type": "module"`; `vercel.json` sets nothing special beyond clean URLs and `/admin` → `public/admin.html`.
- [ ] **Step 4:** Run `npm test` in `hll-parking` → passes.
- [ ] **Step 5:** Commit `add scaffold and validation library`.

### Task 3: Database module

**Files:**
- Create: `hll-parking/schema.sql`, `hll-parking/api/_lib/db.js`, `hll-parking/tests/db.test.js`
- Modify: `hll-parking/package.json` (add `@neondatabase/serverless`; dev: `@electric-sql/pglite`)

**Interfaces:**
- Consumes: `normalizePlate`, `escapeLike` from Task 2.
- Produces from `db.js`, all taking an injected `sql` client as first argument so tests can pass PGlite:
  - `createDb(sql)` returning:
    - `searchCars(q: string): Promise<Car[]>` (plate substring on normalized query, or color match; active only; max 20; exact plate first, then newest)
    - `addCar(c: {firstName, plate, color, phone}): Promise<Car>` throws `{code: "DUPLICATE_PLATE"}` on unique violation
    - `removeCarByPlate(plate: string): Promise<boolean>`
    - `listAll(): Promise<Car[]>`, `updateCar(id, patch): Promise<Car>`, `restoreCar(id)`, `hardDeleteCar(id)`
    - `getSetting(key): Promise<string|null>`, `setSetting(key, value): Promise<void>`
  - `Car` = `{id, firstName, plate, color, phone, createdAt, removedAt}`
- `schema.sql`: tables `cars` and `settings` per the spec, plus the partial unique index.

- [ ] **Step 1:** Write failing tests against in-memory PGlite loading `schema.sql`: add then search by `"sba 12"` and by `"white"`; search `"%"` returns nothing; duplicate active plate throws `DUPLICATE_PLATE`; remove then re-add the same plate succeeds; removed cars absent from search but present in `listAll`; 25 matching cars return 20.
- [ ] **Step 2:** Run `npm test` → fails.
- [ ] **Step 3:** Implement `schema.sql` and `db.js` with parameterized queries only; `searchCars` uses `ILIKE ... ESCAPE '\'` on `escapeLike(q)`.
- [ ] **Step 4:** Run `npm test` → passes.
- [ ] **Step 5:** Commit `add database schema and access module`.

### Task 4: Rate limiter, cookies and access-code logic

**Files:**
- Create: `hll-parking/api/_lib/security.js`, `hll-parking/tests/security.test.js`

**Interfaces:**
- Produces:
  - `rateLimit(key: string, limit = 10, windowMs = 600000, now = Date.now()): boolean` (true = allowed; in-memory per instance, noted as best effort)
  - `signToken(payload: string, secret: string): string` and `verifyToken(token: string, secret: string): string | null` (HMAC-SHA256, constant-time compare)
  - `hashCode(code: string): string` and `checkCode(code: string, hash: string): boolean` (scrypt with salt, constant-time)
  - `getCookie(req, name): string | null`, `setCookie(res, name, value, {maxAgeSec})` (HttpOnly, Secure, SameSite=Lax)

- [ ] **Step 1:** Failing tests: 11th call within window returns false and a call after the window returns true; a tampered token returns null; `checkCode("abc", hashCode("abc"))` true and `"abd"` false.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement using `node:crypto`. **Step 4:** Run → pass.
- [ ] **Step 5:** Commit `add rate limiting, signing and code hashing`.

### Task 5: Public API (search, register, remove, access)

**Files:**
- Create: `hll-parking/api/search.js`, `api/cars.js`, `api/remove.js`, `api/access.js`, `api/_lib/handlers.js`, `tests/api.test.js`

**Interfaces:**
- Consumes: Tasks 2 to 4.
- Produces handler factories in `handlers.js`, each `(deps: {db, env, now}) => (req, res) => Promise<void>`, so tests call them with fakes:
  - `searchHandler`: `GET ?q=`; empty `q` returns `{cars: []}`; if `access_code_enabled` is `"true"` and the access cookie is missing or invalid, returns 401 `{error: "access_code_required"}` with no car data. Returned cars omit ids and removal fields.
  - `registerHandler`: `POST` body JSON; 400 with `errors` map on invalid, 409 `{error: "plate_taken"}`, 201 on success; rate limited (429).
  - `removeHandler`: `POST {plate}`; 200 `{removed: true}` or 404; rate limited.
  - `accessHandler`: `POST {code}`; on match sets a signed 12-hour cookie; wrong code 401; rate limited.
- The four files in `api/` are thin wrappers that build real deps (Neon client from `DATABASE_URL`) and call these.

- [ ] **Step 1:** Failing tests: valid register then search returns it; `"sba-1234 z"` register conflicts with `SBA1234Z`; invalid phone returns 400 with `errors.phone`; remove of unknown plate 404; with access code on, search returns 401 and body has no `plate` key; correct code then search succeeds; 11th wrong code returns 429; first name `<img src=x onerror=alert(1)>` stored and returned verbatim as a string.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement handlers and wrappers. **Step 4:** Run → pass.
- [ ] **Step 5:** Commit `add public API`.

### Task 6: Admin API

**Files:**
- Create: `hll-parking/api/admin/login.js`, `cars.js`, `restore.js`, `export.js`, `settings.js`, `api/_lib/admin-handlers.js`, `tests/admin.test.js`

**Interfaces:**
- Consumes: Tasks 3 to 5.
- Produces (same factory style as Task 5):
  - `adminLoginHandler`: `POST {passcode}` compares to `env.ADMIN_PASSCODE` in constant time; sets signed 8-hour `admin` cookie; wrong 401; rate limited.
  - `adminCarsHandler`: `GET` list all including removed; `PATCH {id, firstName?, color?, phone?, plate?}` validated like register; `DELETE {id, hard?: boolean}` soft removes, or permanently deletes when `hard` is true.
  - `adminRestoreHandler`: `POST {id}`; 409 if another active entry has that plate.
  - `adminExportHandler`: `GET` returns `text/csv` of all rows; cells starting with `=`, `+`, `-` or `@` are prefixed with `'`.
  - `adminSettingsHandler`: `GET` returns `{accessCodeEnabled}` (never the code or hash); `PUT {accessCodeEnabled, accessCode?}`; enabling requires a code of 4 or more chars, stored via `hashCode`.
- Every handler except login returns 401 without a valid admin cookie.

- [ ] **Step 1:** Failing tests: no cookie and tampered cookie both 401 on every route; login success then list shows removed rows; restore conflict 409; CSV cell `=1+1` is exported as `'=1+1`; settings never echo the code; enabling with a 2-char code is rejected.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** Run → pass.
- [ ] **Step 5:** Commit `add admin API`.

### Task 7: Public front end

**Files:**
- Create: `hll-parking/public/index.html`, `public/app.js`, `public/style.css`

**Interfaces:**
- Consumes: the API from Task 5 and the look from the approved Task 1 preview.
- Produces: the live Search, Register, Remove and Access-code screens. Search runs after a 250 ms pause in typing; the call button is `<a href="tel:+65XXXXXXXX">`; on a 401 `access_code_required` the page shows the access screen and retries.

- [ ] **Step 1:** Port the approved preview markup and styling; replace fake data with `fetch` calls; render every user string with `textContent`; show server `errors` under the matching field.
- [ ] **Step 2:** With `npx vercel dev` (or a small local static plus function runner if not logged in), walk through: register a car, search by plate fragment and color, call link format, remove it, register again.
- [ ] **Step 3:** Check at 375 px width and at desktop width; no horizontal scroll; tap targets at least 44 px.
- [ ] **Step 4:** Commit `add public front end`.

### Task 8: Admin front end

**Files:**
- Create: `hll-parking/public/admin.html`, `public/admin.js`

**Interfaces:**
- Consumes: Task 6 API. Produces the `/admin` page: passcode gate, table of all entries (removed ones greyed), per-row Edit, Remove, Restore, Delete permanently (with a confirm), Export CSV button, and a Settings panel for the shared access code (toggle plus code field).

- [ ] **Step 1:** Build the page with `textContent` rendering and a confirm step on permanent delete.
- [ ] **Step 2:** Manually verify: wrong passcode rejected; remove then restore a car; toggling the access code on makes the public page ask for it, and off makes it open again.
- [ ] **Step 3:** Commit `add admin page`.

### Task 9: Documentation and deployment

**Files:**
- Create: `hll-parking/README.md`

**Interfaces:**
- Produces: setup notes the owner follows.

- [ ] **Step 1:** README covers: what the app is, env vars (`DATABASE_URL`, `ADMIN_PASSCODE`, `SESSION_SECRET`), how to run `schema.sql`, how to run tests and local dev.
- [ ] **Step 2: (needs the owner)** Owner logs into Vercel and approves the Neon database through the Marketplace; set the three env vars; run `schema.sql` on the database; deploy; confirm the URL `hll-parking.vercel.app` (pick another name if taken).
- [ ] **Step 3:** Smoke test the live URL: register, search, remove, admin login. Change the admin passcode from any placeholder before sharing the link.
- [ ] **Step 4:** Commit `add README`.

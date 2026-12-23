# HLL Parking

A shared online directory for the cars parked outside the office. Owners register a car (first name, plate, color, handphone). A blocked driver searches by plate or color and sees the owner's first name and handphone, with a Call button.

- Design: `docs/superpowers/specs/2026-12-22-hll-parking-design.md`
- Plan: `docs/superpowers/plans/2026-12-22-hll-parking.md`
- Look-and-feel preview (sample data, no server): `preview/preview.html`

## How it is built

- `public/`: the pages (`index.html` + `app.js`, `admin.html` + `admin.js`, shared `common.js`, `style.css`). No framework, no build step.
- `api/`: Vercel serverless functions. Logic lives in `api/_lib/` (`validate.js`, `db.js`, `security.js`, `handlers.js`, `admin-handlers.js`); the files in `api/` are thin wrappers.
- `schema.sql`: the Postgres tables (`cars`, `settings`).
- `tests/`: Node's built-in test runner with an in-memory Postgres (PGlite), so no cloud account is needed to test.

## Run the tests

```powershell
npm install
npm test
```

## Try it on your computer (sample data, nothing saved)

```powershell
npm run local
```

Open http://localhost:3000 (admin at http://localhost:3000/admin, passcode `admin`). This uses an in-memory database that resets every time you start it.

## Deploy to Vercel (needs your Vercel login)

1. In the Vercel dashboard create a project named `hll-parking` from this `hll-parking` folder (or run `npx vercel` inside it and log in when asked).
2. In the project, open **Storage** and add **Neon Postgres** from the Marketplace. This creates the `DATABASE_URL` environment variable.
3. Add two more environment variables (Production, Preview and Development):
   - `ADMIN_PASSCODE`: the passcode for `/admin`. Choose your own; do not reuse the preview's `admin`.
   - `SESSION_SECRET`: a long random string (30+ characters). It signs the login cookies.
4. Create the tables: open the Neon console's SQL editor for that database and run the contents of `schema.sql` once.
5. Deploy (`npx vercel --prod`, or push to the connected Git repo). The link will be `https://hll-parking.vercel.app` if that name is free; otherwise Vercel suggests a variant, and you can add your own domain under **Domains**.
6. Smoke test the live link: register a car, search for it, remove it, then log into `/admin`.

## Settings you control (in /admin)

- **Shared access code**: off by default (open link). Turn it on to make visitors enter the office code before they can search, register or remove. Changing the code logs everyone out of the code gate within 12 hours; there is no list of who entered it.

## Notes and limits

- Anyone with the link can see names and phone numbers (stated on the register form). Turn on the access code if the link spreads beyond the office.
- A car owner removes their own entry by typing the plate. Plates are not secret, so anyone could remove someone else's entry; removal only hides it, and the admin can restore it from `/admin`.
- Attempt limits (10 per 10 minutes per visitor) are kept in server memory, so they are a speed bump, not a hard guarantee.
- Phone numbers are Singapore handphones (8 digits starting with 8 or 9, optional +65).
- **PDPA consent:** Register shows a consent popup first. The server refuses a registration unless the page confirms the owner agreed, and stores the date and time in `cars.consented_at`. `/admin` shows it in a "Consented" column (in the viewer's local time) and the CSV export includes it. Older databases get the column added automatically on the first request; running the current `schema.sql` adds it too.

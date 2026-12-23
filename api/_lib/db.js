// Database access. `query(text, params) => Promise<rows[]>` is injected so tests can use
// in-memory Postgres and production can use Neon. Every statement is parameterized.
import { normalizePlate, escapeLike } from "./validate.js";

const COLS = "id, first_name, plate, color, phone, created_at, removed_at, consented_at";

const toCar = (r) => ({
  id: r.id,
  firstName: r.first_name,
  plate: r.plate,
  color: r.color,
  phone: r.phone,
  createdAt: r.created_at,
  removedAt: r.removed_at,
  consentedAt: r.consented_at,
});

// Postgres unique violation (SQLSTATE 23505) -> our own error code.
function mapError(e) {
  if (e && e.code === "23505") {
    const err = new Error("plate already registered");
    err.code = "DUPLICATE_PLATE";
    return err;
  }
  return e;
}

export function createDb(query) {
  // Databases created before consent tracking lack the consented_at column. Add it once per
  // server instance, before the first statement. Harmless when the column already exists.
  let upgrade;
  const ensureSchema = () => (upgrade ??= query(
    "ALTER TABLE cars ADD COLUMN IF NOT EXISTS consented_at TIMESTAMPTZ", [],
  ).catch((e) => {
    upgrade = undefined; // try again on the next request
    console.error("schema upgrade failed", e);
  }));

  async function run(text, params) {
    try {
      await ensureSchema();
      return await query(text, params);
    } catch (e) {
      throw mapError(e);
    }
  }

  return {
    async searchCars(q) {
      const np = normalizePlate(q);
      if (!np) return [];
      const colorLike = `%${escapeLike(String(q).trim().toLowerCase())}%`;
      const rows = await run(
        `SELECT ${COLS} FROM cars
          WHERE removed_at IS NULL
            AND (plate LIKE $1 OR lower(color) LIKE $2 ESCAPE '\\')
          ORDER BY (plate = $3) DESC, id DESC
          LIMIT 20`,
        [`%${np}%`, colorLike, np],
      );
      return rows.map(toCar);
    },

    // consentedAt: when the owner agreed to the PDPA notice. Only call after they have agreed.
    async addCar({ firstName, plate, color, phone }, consentedAt = new Date()) {
      const rows = await run(
        `INSERT INTO cars (first_name, plate, color, phone, consented_at) VALUES ($1, $2, $3, $4, $5) RETURNING ${COLS}`,
        [firstName, plate, color, phone, consentedAt],
      );
      return toCar(rows[0]);
    },

    async removeCarByPlate(plate) {
      const rows = await run(
        `UPDATE cars SET removed_at = now() WHERE plate = $1 AND removed_at IS NULL RETURNING id`,
        [normalizePlate(plate)],
      );
      return rows.length > 0;
    },

    async listAll() {
      const rows = await run(`SELECT ${COLS} FROM cars ORDER BY (removed_at IS NOT NULL), id DESC`, []);
      return rows.map(toCar);
    },

    async updateCar(id, patch) {
      const rows = await run(
        `UPDATE cars SET
            first_name = COALESCE($2, first_name),
            plate      = COALESCE($3, plate),
            color      = COALESCE($4, color),
            phone      = COALESCE($5, phone)
          WHERE id = $1 RETURNING ${COLS}`,
        [id, patch.firstName ?? null, patch.plate ?? null, patch.color ?? null, patch.phone ?? null],
      );
      return rows[0] ? toCar(rows[0]) : null;
    },

    async softRemoveById(id) {
      const rows = await run(
        `UPDATE cars SET removed_at = now() WHERE id = $1 AND removed_at IS NULL RETURNING id`,
        [id],
      );
      return rows.length > 0;
    },

    async restoreCar(id) {
      const rows = await run(`UPDATE cars SET removed_at = NULL WHERE id = $1 RETURNING ${COLS}`, [id]);
      return rows[0] ? toCar(rows[0]) : null;
    },

    async hardDeleteCar(id) {
      const rows = await run(`DELETE FROM cars WHERE id = $1 RETURNING id`, [id]);
      return rows.length > 0;
    },

    async getSetting(key) {
      const rows = await run(`SELECT value FROM settings WHERE key = $1`, [key]);
      return rows[0] ? rows[0].value : null;
    },

    async setSetting(key, value) {
      await run(
        `INSERT INTO settings (key, value) VALUES ($1, $2)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [key, value],
      );
    },
  };
}

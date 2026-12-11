// Mahalliy sinov: Neon drayverining kerakli qismini (sql.query, sql.transaction) PGlite — brauzersiz,
// kompyuterning o'zida ishlaydigan haqiqiy PostgreSQL — bilan almashtiradi. Neon kaliti kerak emas.
import { PGlite } from "@electric-sql/pglite";

export function pgliteSql(dataDir) {
  const db = new PGlite(dataDir);
  const rows = (r) => r.rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v])));
  return {
    // Neon kabi "dangasa": await qilinganda yoki transaction ichida bajariladi
    query(text, params = []) { return { text, params, then: (res, rej) => db.query(text, params).then(rows).then(res, rej) }; },
    async transaction(queries) {
      return db.transaction(async (tx) => { const out = []; for (const q of queries) out.push(rows(await tx.query(q.text, q.params))); return out; });
    },
  };
}

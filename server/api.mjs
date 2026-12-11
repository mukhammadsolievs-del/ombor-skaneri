// Umumiy ombor API: telefonlar shu yerga so'rov yuboradi, funksiya esa Neon (PostgreSQL) bazasiga yozadi.
// Hostingdan qat'i nazar bir xil: Vercel (api/index.mjs), Netlify (netlify/functions/api.mjs), mahalliy (scripts/dev.mjs).
// Bazaning ulanish satri faqat serverda (hosting → Environment variables → DATABASE_URL) turadi, brauzerga chiqmaydi.
//
//   GET  /api/sync?since=<ms>&colls=products,units   → { now, docs: [{ coll, id, data, deleted }] }
//   POST /api/write  { changes: [...] }                → { ok: true }
//   GET  /api/kurs                                     → { rate, date } — Markaziy bank USD kursi (cbu.uz)
//
// Kirish: "x-ombor" sarlavhasidagi ombor kodi (20–40 belgi). Kodni biladigan telefon shu omborni o'qiy va yoza oladi
// (Firestore qoidalaridagi bilan bir xil). Omborlar ro'yxatini olish imkoni yo'q.
import { neon } from "@neondatabase/serverless";

const OMBOR_RE = /^[A-Za-z0-9]{20,40}$/;
const COLLS = ["products", "units", "firms", "customers", "ops", "kurs", "devices"];
const CBU_URL = "https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/";
let cbuCache = null; // { at, rate, date } — Markaziy bank kursi, 30 daqiqa saqlanadi

async function cbuRate() {
  if (cbuCache && Date.now() - cbuCache.at < 30 * 60 * 1000) return cbuCache;
  const r = await fetch(CBU_URL, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error("Markaziy bank javob bermadi: " + r.status);
  const j = await r.json();
  const x = Array.isArray(j) ? j[0] : null;
  const rate = x ? Number(String(x.Rate).replace(",", ".")) : NaN;
  if (!isFinite(rate) || rate <= 0) throw new Error("Markaziy bank kursi o'qilmadi");
  cbuCache = { at: Date.now(), rate, date: String(x.Date || "") };
  return cbuCache;
}
const ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/;
const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
const MAX_CHANGES = 500;
const NOW = "(extract(epoch from clock_timestamp()) * 1000)::bigint";

let sql = null, ready = null;
function db() {
  if (!sql) {
    // DATABASE_URL — qo'lda qo'yilgan; POSTGRES_URL — Vercel'ning Neon integratsiyasi qo'yadigan nom
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.NETLIFY_DATABASE_URL;
    if (!url) throw new Error("Serverda DATABASE_URL sozlanmagan");
    sql = neon(url);
  }
  return sql;
}
function ensureSchema() {
  if (!ready) {
    ready = db().transaction([
      db().query(`CREATE TABLE IF NOT EXISTS docs (
        ombor text NOT NULL, coll text NOT NULL, id text NOT NULL,
        data jsonb NOT NULL DEFAULT '{}'::jsonb, deleted boolean NOT NULL DEFAULT false,
        updated_at bigint NOT NULL, PRIMARY KEY (ombor, coll, id))`),
      db().query("CREATE INDEX IF NOT EXISTS docs_ombor_updated ON docs (ombor, updated_at)"),
    ]).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// Faqat mahalliy sinov uchun (scripts/dev.mjs): Neon o'rniga boshqa PostgreSQL ulash
export function useSqlForTests(s) { sql = s; ready = null; }

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

// Bitta o'zgarish → bitta SQL so'rov. Hammasi bitta tranzaksiyada bajariladi.
function changeQuery(ombor, c) {
  if (!isObj(c) || !COLLS.includes(c.coll) || typeof c.id !== "string" || !ID_RE.test(c.id)) throw new Error("Noto'g'ri o'zgarish");
  if (c.del) {
    return db().query(`INSERT INTO docs (ombor, coll, id, data, deleted, updated_at) VALUES ($1, $2, $3, '{}'::jsonb, true, ${NOW})
      ON CONFLICT (ombor, coll, id) DO UPDATE SET data = '{}'::jsonb, deleted = true, updated_at = ${NOW}`, [ombor, c.coll, c.id]);
  }
  if (!isObj(c.set)) throw new Error("Noto'g'ri ma'lumot");
  const inc = isObj(c.inc) ? c.inc : {};
  for (const [k, v] of Object.entries(inc)) if (!KEY_RE.test(k) || typeof v !== "number" || !isFinite(v)) throw new Error("Noto'g'ri inc");
  if (!c.merge) {
    return db().query(`INSERT INTO docs (ombor, coll, id, data, deleted, updated_at) VALUES ($1, $2, $3, $4::jsonb, false, ${NOW})
      ON CONFLICT (ombor, coll, id) DO UPDATE SET data = EXCLUDED.data, deleted = false, updated_at = ${NOW}`,
      [ombor, c.coll, c.id, JSON.stringify({ ...c.set, ...inc })]);
  }
  // merge: mavjud hujjat + yangi maydonlar; inc maydonlari atomik qo'shiladi (masalan qty + 50)
  const params = [ombor, c.coll, c.id, JSON.stringify({ ...c.set, ...inc }), JSON.stringify(c.set)];
  let expr = "(CASE WHEN docs.deleted THEN '{}'::jsonb ELSE docs.data END) || $5::jsonb";
  for (const [k, v] of Object.entries(inc)) {
    params.push(k, v);
    const kp = "$" + (params.length - 1), vp = "$" + params.length;
    expr = `jsonb_set(${expr}, ARRAY[${kp}::text], to_jsonb(COALESCE(CASE WHEN docs.deleted THEN 0 ELSE (docs.data->>${kp}::text)::numeric END, 0) + ${vp}::numeric))`;
  }
  return db().query(`INSERT INTO docs (ombor, coll, id, data, deleted, updated_at) VALUES ($1, $2, $3, $4::jsonb, false, ${NOW})
    ON CONFLICT (ombor, coll, id) DO UPDATE SET data = ${expr}, deleted = false, updated_at = ${NOW}`, params);
}

export default async (req) => {
  const url = new URL(req.url);
  // Vercel'da /api/* so'rovlari api/index ga ?route=... bilan yo'naltiriladi
  const route = (url.searchParams.get("route") ?? url.pathname.replace(/^\/api\/?/, "")).replace(/^\/+|\/+$/g, "");
  const ombor = req.headers.get("x-ombor") || "";
  if (!OMBOR_RE.test(ombor)) return json({ error: "Ombor kodi noto'g'ri" }, 400);
  try {
    if (route === "kurs" && req.method === "GET") {
      try { const k = await cbuRate(); return json({ rate: k.rate, date: k.date, source: "cbu" }); }
      catch (e) { return json({ error: e.message }, 502); }
    }
    await ensureSchema();
    if (route === "sync" && req.method === "GET") {
      const since = Math.max(0, Math.floor(Number(url.searchParams.get("since")) || 0));
      const colls = (url.searchParams.get("colls") || COLLS.join(",")).split(",").filter((c) => COLLS.includes(c));
      const [[{ now }], docs] = await db().transaction([
        db().query(`SELECT ${NOW} AS now`),
        since
          ? db().query("SELECT coll, id, data, deleted FROM docs WHERE ombor = $1 AND coll = ANY($2::text[]) AND updated_at > $3", [ombor, colls, since])
          : db().query("SELECT coll, id, data, deleted FROM docs WHERE ombor = $1 AND coll = ANY($2::text[]) AND NOT deleted", [ombor, colls]),
      ]);
      return json({ now: Number(now), docs });
    }
    if (route === "write" && req.method === "POST") {
      const body = await req.json().catch(() => null);
      const changes = body && Array.isArray(body.changes) ? body.changes : null;
      if (!changes || !changes.length || changes.length > MAX_CHANGES) return json({ error: "O'zgarishlar ro'yxati noto'g'ri" }, 400);
      let queries;
      try { queries = changes.map((c) => changeQuery(ombor, c)); } catch (e) { return json({ error: e.message }, 400); }
      await db().transaction(queries);
      return json({ ok: true });
    }
    return json({ error: "Topilmadi" }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: "Baza xatosi: " + (e && e.message || e) }, 500);
  }
};


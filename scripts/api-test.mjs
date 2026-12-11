// API sinovi: netlify/functions/api.mjs ni xotiradagi PostgreSQL (PGlite) bilan tekshiradi. Neon kaliti kerak emas.
//   npm test
import assert from "node:assert/strict";
import api, { useSqlForTests } from "../server/api.mjs";
import { pgliteSql } from "./pglite-sql.mjs";

useSqlForTests(pgliteSql()); // xotirada — har safar toza baza
const A = "TestOmborAAAAAAAAAAAAAAA1", B = "TestOmborBBBBBBBBBBBBBBB2";
async function call(path, { ombor = A, method = "GET", body } = {}) {
  const r = await api(new Request("http://x/api/" + path, { method, headers: { "x-ombor": ombor, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }));
  return { status: r.status, json: await r.json() };
}
const write = (changes, ombor) => call("write", { method: "POST", body: { changes }, ombor });
const sync = (since = 0, colls, ombor) => call(`sync?since=${since}` + (colls ? `&colls=${colls}` : ""), { ombor });
let passed = 0;
async function t(name, fn) { await fn(); passed++; console.log("  ✓ " + name); }

console.log("API sinovi (PGlite):");
await t("noto'g'ri ombor kodi rad etiladi", async () => {
  assert.equal((await call("sync", { ombor: "qisqa" })).status, 400);
});
await t("bo'sh ombor — bo'sh ro'yxat", async () => {
  const r = await sync(); assert.equal(r.status, 200); assert.deepEqual(r.json.docs, []); assert.ok(r.json.now > 0);
});
await t("tovar yoziladi va o'qiladi", async () => {
  assert.equal((await write([{ coll: "products", id: "p-1", set: { code: "111", name: "Choy", qty: 10, price: 22000, costUsd: 1.4 } }])).status, 200);
  const d = (await sync()).json.docs.find((x) => x.id === "p-1");
  assert.equal(d.data.name, "Choy"); assert.equal(d.data.qty, 10); assert.equal(d.data.costUsd, 1.4);
});
await t("merge + inc: qoldiq qo'shiladi, boshqa maydonlar saqlanadi", async () => {
  await write([{ coll: "products", id: "p-1", merge: true, set: { price: 23000 }, inc: { qty: 5, soldCount: 2 } }]);
  const d = (await sync()).json.docs.find((x) => x.id === "p-1").data;
  assert.equal(d.qty, 15); assert.equal(d.soldCount, 2); assert.equal(d.price, 23000); assert.equal(d.name, "Choy");
});
await t("bir vaqtdagi 20 ta sotuv (−1) yo'qolmaydi", async () => {
  await Promise.all(Array.from({ length: 20 }, () => write([{ coll: "products", id: "p-1", merge: true, set: {}, inc: { qty: -1 } }])));
  assert.equal((await sync()).json.docs.find((x) => x.id === "p-1").data.qty, -5);
});
await t("bir nechta o'zgarish bitta tranzaksiyada (sotuv + qoldiq)", async () => {
  await write([
    { coll: "ops", id: "o-1", set: { id: "o-1", type: "sotuv", total: 46000, paid: 0, rate: 12850 } },
    { coll: "products", id: "p-1", merge: true, set: { lastSold: 1 }, inc: { qty: -2 } },
  ]);
  const docs = (await sync()).json.docs;
  assert.ok(docs.find((x) => x.id === "o-1")); assert.equal(docs.find((x) => x.id === "p-1").data.qty, -7);
});
await t("noto'g'ri o'zgarish butun paketni bekor qiladi", async () => {
  const r = await write([{ coll: "ops", id: "o-2", set: { type: "x" } }, { coll: "yomon", id: "z", set: {} }]);
  assert.equal(r.status, 400);
  assert.ok(!(await sync()).json.docs.find((x) => x.id === "o-2"));
});
await t("since: faqat yangi o'zgarishlar va o'chirilganlar keladi", async () => {
  const before = (await sync()).json.now;
  await new Promise((r) => setTimeout(r, 5));
  await write([{ coll: "ops", id: "o-1", del: true }, { coll: "kurs", id: "2026-12-11", set: { date: "2026-12-11", rate: 12147.71, source: "cbu" } }]);
  const inc = (await sync(before)).json.docs;
  assert.ok(inc.find((x) => x.id === "o-1" && x.deleted)); assert.ok(inc.find((x) => x.coll === "kurs"));
  assert.ok(!inc.find((x) => x.id === "p-1"), "o'zgarmagan tovar qayta kelmasligi kerak");
  assert.ok(!(await sync()).json.docs.find((x) => x.id === "o-1"), "to'liq ro'yxatda o'chirilgan bo'lmasligi kerak");
});
await t("o'chirilgan hujjat qayta yozilsa tiklanadi, inc 0 dan boshlanadi", async () => {
  await write([{ coll: "products", id: "p-9", set: { code: "9", qty: 50 } }]);
  await write([{ coll: "products", id: "p-9", del: true }]);
  await write([{ coll: "products", id: "p-9", merge: true, set: { code: "9" }, inc: { qty: 3 } }]);
  assert.equal((await sync()).json.docs.find((x) => x.id === "p-9").data.qty, 3);
});
await t("colls filtri (skaner faqat products, units)", async () => {
  const docs = (await sync(0, "products,units")).json.docs;
  assert.ok(docs.length && docs.every((x) => x.coll === "products" || x.coll === "units"));
});
await t("boshqa ombor ma'lumoti ko'rinmaydi", async () => {
  assert.deepEqual((await sync(0, null, B)).json.docs, []);
});
await t("Vercel yo'nalishi: /api/index?route=sync va Vercel ulagichi", async () => {
  const { GET } = await import("../api/index.mjs");
  const r = await GET(new Request("http://x/api/index?route=sync&since=0", { headers: { "x-ombor": A } }));
  assert.equal(r.status, 200); assert.ok((await r.json()).docs.length > 0);
});
await t("Netlify ulagichi", async () => {
  const m = await import("../netlify/functions/api.mjs");
  assert.equal(m.config.path, "/api/*");
  assert.equal((await m.default(new Request("http://x/api/sync", { headers: { "x-ombor": A } }))).status, 200);
});
await t("kurs: Markaziy bank (internet kerak)", async () => {
  const r = await call("kurs");
  if (r.status === 200) { assert.ok(r.json.rate > 1000); console.log(`      1 $ = ${r.json.rate} so'm (${r.json.date})`); }
  else console.log("      (internet yo'q — o'tkazib yuborildi: " + r.json.error + ")");
});
console.log(`\nHammasi o'tdi: ${passed} ta sinov.`);

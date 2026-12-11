// Vercel funksiyasi: /api/* → shu fayl (vercel.json dagi rewrite ?route=... qo'shadi). Asosiy kod — server/api.mjs.
import handler from "../server/api.mjs";

export const GET = (req) => handler(req);
export const POST = (req) => handler(req);

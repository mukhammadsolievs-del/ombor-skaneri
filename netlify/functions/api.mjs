// Netlify funksiyasi (Vercel o'rniga Netlify ishlatilsa). Asosiy kod — server/api.mjs.
import handler from "../../server/api.mjs";

export default handler;
export const config = { path: "/api/*" };

# Do'kon hisobi va ombor skaneri

- `public/index.html` — **Sotuv** ilovasi: Dona / Optom / Nasiya sotuv, Narx, Ombor, Nasiya, Firma, kassa (so'm va $), hisobot.
- `public/skaner.html` — **Skaner** ilovasi: kamera bilan kirim va sotuv.
- `server/api.mjs` — umumiy API (`/api/sync`, `/api/write`, `/api/kurs`), ma'lumotlar Neon (PostgreSQL) bazasida.

## Joylash (Vercel)

Loyiha Vercel'da GitHub'ga ulangan: `main` ga har bir push avtomatik joylanadi.
Baza — Vercel Storage → Neon; ulanish satri loyihaga `DATABASE_URL` sifatida o'zi qo'shilgan (repoda saqlanmaydi).

## Kompyuterda sinash

```bash
npm install
npm test            # API sinovlari (kompyuterdagi vaqtinchalik PostgreSQL)
npm run dev:local   # http://localhost:8888 — Neon'siz
```

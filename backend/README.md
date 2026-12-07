# BMSIT&M Campus Navigation API

## Local setup

1. Fill the blank values in `.env` (or copy `.env.example` to `.env`).
2. Create an administrator password hash with `npm run admin:hash` and paste it into `ADMIN_PASSWORD_HASH`.
3. Run `npm install`, then `npm run dev`.

The API creates a small PostgreSQL table on first start and seeds it from `src/data.json`. If no `DATABASE_URL` is configured, it uses the JSON file for local development. The public directory and search endpoints do not require a user account. All `/api/admin/*` data changes require a signed admin token. The admin login is rate limited and tokens expire after eight hours.

## Hosting

Deploy this folder as the Render service root. Set `FRONTEND_ORIGIN` to the deployed Vercel URL, along with `DATABASE_URL` (use the Neon pooled URL), `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `JWT_SECRET`, and `GEMINI_API_KEY`. `GEMINI_MODEL` defaults to `gemini-3.6-flash` and can be set to `gemini-3.5-flash-lite`.

The JSON file is the seed and local fallback. With Neon configured, administrator edits persist in PostgreSQL across deploys.

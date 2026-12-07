# BMSIT&M Campus Navigation

## Local setup

Copy `.env.example` to `.env`, run `npm install`, then `npm run dev`. Set `VITE_API_URL` to the deployed Render API URL for a Vercel deployment.

The map uses OpenStreetMap tiles. Its campus marker is an approximate centre point and must be checked against the campus entrance before launch. Browser GPS needs HTTPS outside localhost.

## Vercel

Import this repository and set the Vercel project root to `Frontend`. Vite uses `npm run build` and outputs `dist`.

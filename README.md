# Pinpoint

Log once, count everywhere. Pinpoint tracks the places and things you have been to or done (countries, World Heritage sites, F1 circuits, stadiums, climbs, festivals, cars and more). One log counts toward every list the thing belongs to.

Build plan: https://claude.ai/artifact/XjdieJAzPVyxHxnZkpjoDt (summary in [docs/build-plan.md](docs/build-plan.md)).

## Stack

- Next.js 16.5 (App Router, `src/`), React 19, Tailwind 4, deployed on Vercel
- Supabase: Postgres 17 with PostGIS, pg_trgm and unaccent; Auth (Google, email fallback); Storage
- GitHub Actions for CI and data loads

## Local setup

```bash
npm ci
cp .env.example .env.local   # fill in the publishable key from Supabase > Project Settings > API Keys
npm run dev
```

Never commit `.env.local` or the secret key.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on http://localhost:3000 |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no output |
| `npm run build` | Production build |
| `npm test` | Import tests |
| `npm run import` | Builds and loads catalogues, see [scripts/import](scripts/import/README.md) |

## Database

Migrations live in `supabase/migrations/` and match what is applied to the Supabase project (`supabase_migrations.schema_migrations`). Add new changes as new migration files; never edit an applied one.

See [CLAUDE.md](CLAUDE.md) for the data-model rules.

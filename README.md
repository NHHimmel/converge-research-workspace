# Research Workspace

An academic research workspace built as a Next.js modular monolith backed by Supabase (Postgres, Auth, Storage, and Row-Level Security).

## Stack

- **Framework:** Next.js 15 (App Router, React 19, TypeScript strict mode)
- **Styling:** Tailwind CSS v4 (calm academic light theme, system font stack)
- **Backend / Database:** Supabase (`@supabase/supabase-js`, `@supabase/ssr`)
- **Validation:** Zod
- **Testing & Quality:** Vitest, ESLint 9, TypeScript (`tsc --noEmit`)

## Modular Monolith Boundaries

- `src/app/` — App Router pages, layouts, and API v1 route handlers (`src/app/api/v1/*`)
- `src/lib/` — Shared server/client utilities (environment parsing, structured logging, API responses, Supabase clients)
- `src/modules/` — Feature domain modules (isolated domain logic and data access)
- `src/integrations/` — External scholarly metadata adapters (Crossref, OpenAlex, Semantic Scholar, Unpaywall)
- `supabase/migrations/` — Versioned SQL schema and Row-Level Security policies
- `tests/` — Vitest unit and integration test suites

## Environment Setup

1. Copy `.env.example` to `.env.local`:

   ```powershell
   Copy-Item .env.example .env.local
   ```

2. Populate the variables in `.env.local`:
   - `NEXT_PUBLIC_APP_URL` — Application base URL (default `http://localhost:3000`)
   - `NEXT_PUBLIC_APP_NAME` — Display name (`"Research Workspace"`)
   - `NEXT_PUBLIC_SUPABASE_URL` — Your Supabase project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Your Supabase anonymous/publishable key
   - `SUPABASE_SERVICE_ROLE_KEY` — Server-only Supabase service role key (never expose to client bundles)
   - `METADATA_CONTACT_EMAIL` — Contact email for polite academic metadata API requests
   - `SEMANTIC_SCHOLAR_API_KEY` — Optional Semantic Scholar API key
   - `LOG_LEVEL` — Server log verbosity (`debug`, `info`, `warn`, `error`)

## Applying Supabase Migrations

Apply SQL migrations in `supabase/migrations/` in chronological order using the Supabase CLI or SQL Editor:

```powershell
supabase db push
```

## Verification Commands

Run all foundation checks from the repository root:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

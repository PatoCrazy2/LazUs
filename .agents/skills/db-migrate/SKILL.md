---
name: db-migrate
description: Manage PostgreSQL database migrations locally using Docker and Drizzle ORM, verify schema sync, and launch Drizzle Studio.
---

# Database Migration & Local Postgres Runbook

Use this skill whenever you need to start the local PostgreSQL database, apply schema modifications, generate migration files, or inspect database records.

---

## Prerequisites & Environment

1. Ensure Docker is running on your machine.
2. Local connection string standard:
   ```env
   DATABASE_URL="postgresql://postgres:postgrespassword@localhost:5432/lazus_db"
   ```

---

## Step 1: Verify and Start Local PostgreSQL Container

Check if the local PostgreSQL container is running:

```powershell
docker compose ps
```

If it is not running or not started, start it in detached mode:

```powershell
docker compose up -d postgres
```

Wait until the healthcheck confirms readiness:
```powershell
docker compose exec postgres pg_isready -U postgres -d lazus_db
```

---

## Step 2: Edit or Define Schema (`server/db/schema.ts`)

1. Make schema changes exclusively in `server/db/schema.ts` using Drizzle ORM pg table definitions.
2. Verify that:
   - Primary keys use UUIDs (`uuid('id').defaultRandom().primaryKey()`).
   - Foreign keys explicitly declare `onDelete: 'cascade'` or `'restrict'`.
   - Unique constraints are present for invariants (e.g. `(activity_id, user_id)` on `submissions`).
   - Timestamps use `timestamp('created_at', { withTimezone: true }).defaultNow()`.

### Production Safety Guard: Expand-and-Contract Rule (Mandatory)

`wrangler rollback` reverts Worker code and static assets, **never** applied PostgreSQL migrations in Neon. To keep Worker rollbacks 100% safe at all times, every production schema change MUST follow **Expand-and-Contract** across separate deploys:

- **Deploy 1 — Expand (Additive & Backward-Compatible):**
  - Only introduce additive changes: new tables, new indexes, or new columns that are **nullable** or define an explicit **`DEFAULT`**.
  - Never break the currently running (`N-1`) Worker version. Keep legacy columns/tables readable and writable while both versions can coexist.
  - Deploy Worker code (`Deploy N`) that works with both old and new columns (e.g., dual-write or fallback read).
- **Between Deploys — Backfill & Observe:**
  - If historical rows need populating, run an idempotent backfill and observe production stability before contracting.
- **Deploy 2 — Contract (Days Later, After Stability):**
  - First deploy Worker code that no longer reads or writes the deprecated column/table.
  - Only in a subsequent migration after that deploy is stable, apply cleanup DDL (`DROP COLUMN`, `DROP TABLE`, or `SET NOT NULL` once zero `NULL`s are confirmed).

**Forbidden in a single production deploy:**
- `DROP COLUMN` or `DROP TABLE` in the same release that removes references in code.
- `RENAME COLUMN` or `RENAME TABLE` (breaks the previous Worker immediately if rolled back).
- `ADD COLUMN ... NOT NULL` without a `DEFAULT`.
- Incompatible column type changes or stricter `UNIQUE`/`CHECK` constraints without pre-validating existing data.

---

## Step 3: Generate SQL Migrations

Generate the declarative SQL migration file in `drizzle/migrations/`:

```powershell
pnpm run db:generate
```

Inspect the generated `.sql` file in `drizzle/migrations/` carefully:
- Confirm it obeys the **Expand-and-Contract** rule above before merging or applying to Neon.
- Flag and split any destructive `DROP TABLE`, `DROP COLUMN`, `RENAME`, or un-defaulted `NOT NULL` statement into a separate later Contract phase.

---

## Step 4: Apply Migrations to Database

Execute pending migrations against the local PostgreSQL container:

```powershell
pnpm drizzle-kit migrate
```

To verify table synchronization directly in dev:
```powershell
pnpm drizzle-kit push
```
*(Note: Use `drizzle-kit migrate` for production-grade versioned files; `drizzle-kit push` is allowed only for rapid local prototyping).*

---

## Step 5: Visual Inspection with Drizzle Studio

To visually explore tables, rows, and relationships without installing heavy third-party desktop tools:

```powershell
pnpm drizzle-kit studio
```

Open the printed URL (typically `https://local.drizzle.studio` or `http://localhost:4983`) in your browser.

---

## Step 6: Troubleshooting & Common Pitfalls

- **Port 5432 already allocated:** If a local native PostgreSQL service is running on the host, either stop the host service (`Stop-Service postgresql*`) or map the container port in `docker-compose.yml` to `5433:5432`.
- **Neon Cloud Migration:** To apply migrations to the remote Neon production database, temporarily set `$env:DATABASE_URL` to your Neon **direct (non-pooled)** connection string (`sslmode=require`), run `pnpm run db:migrate`, and then clear it with `Remove-Item Env:DATABASE_URL`. For disaster recovery or rolling back destructive SQL changes in Neon, follow the PITR Branching procedure in `docs/operations-runbook.md` (§ 5.3).

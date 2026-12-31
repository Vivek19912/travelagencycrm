# Dashboard KPI Overrides — Production Migration Instructions

Applies to the migrations:

- `20261229090000_dashboard_kpi_overrides` (table — already created manually in
  production, see below)
- `20261229120000_dashboard_kpi_lead_source_overrides` (additive
  `leadSourceOverrides` JSONB column)
- `20261230120000_dashboard_kpi_advanced_overrides` (additive:
  `kpiCardsEnabled` boolean + `confirmedRevenueOverrides`,
  `topDestinationOverrides`, `staffConversionOverrides` JSONB columns;
  re-asserts `leadSourceOverrides` idempotently; no enum changes)
- `20261231120000_dashboard_kpi_lead_page_counts` (additive:
  `leadPageCountOverrides` JSONB column; no enum changes)

## Ownership background (why this file exists)

In production PostgreSQL:

- **`travelcrm`** owns the database objects (tables, the `ActivityAction` enum).
- **`travelcrm_app`** is the application user. It cannot `ALTER TYPE
  "ActivityAction"`, cannot create/alter tables, and must not be given
  ownership or unrestricted privileges to work around that.

The first migration failed as `travelcrm_app` for exactly that reason, and the
`dashboard_kpi_overrides` table was subsequently created manually by
`travelcrm` with CRUD (`SELECT, INSERT, UPDATE, DELETE`) granted to
`travelcrm_app`. The follow-up migration only adds one column and touches no
enums, but `ALTER TABLE` still requires the table owner.

## Option A (recommended): run Prisma migrations as the owner

Run this **before** deploying the new API image, using the owner credentials
supplied through your secrets manager / a one-off shell — never commit them:

```bash
# from the repository root, on a host with the production DATABASE_URL owner
# credentials available (travelcrm). Adjust host/port/db to your environment.
export DATABASE_URL='postgresql://travelcrm:<owner-password>@<host>:<port>/<db>?schema=public'

npm ci
npm run db:generate          # regenerate Prisma Client BEFORE building the API
npm run db:deploy            # applies any pending migrations as travelcrm
```

`migrate deploy` applies only pending migrations; already-applied ones are
skipped via `_prisma_migrations`. Because the table was created manually, its
migration record may be missing — if `db:deploy` tries to re-run
`20261229090000_dashboard_kpi_overrides` and fails on "relation already
exists", mark just that migration as applied (owner credentials):

```bash
npx prisma migrate resolve --applied 20261229090000_dashboard_kpi_overrides \
  --schema apps/api/prisma/schema.prisma
npm run db:deploy            # now applies only the lead-sources column
```

No new grants are needed for the column: `travelcrm_app`'s existing
table-level CRUD privileges cover columns added later. Do **not** grant
`ALL PRIVILEGES`, ownership, or superuser to `travelcrm_app`.

## Option B: apply the single statement manually as the owner

```bash
psql 'postgresql://travelcrm:<owner-password>@<host>:<port>/<db>' \
  -v ON_ERROR_STOP=1 -c \
  'ALTER TABLE "dashboard_kpi_overrides" ADD COLUMN IF NOT EXISTS "leadSourceOverrides" JSONB;'
```

Then record it so future `migrate deploy` runs stay consistent (owner or app
user, whichever can write `_prisma_migrations`):

```bash
npx prisma migrate resolve --applied 20261229120000_dashboard_kpi_lead_source_overrides \
  --schema apps/api/prisma/schema.prisma
```

For the advanced-overrides migration, the equivalent single statement (owner
credentials only) is:

```bash
psql 'postgresql://travelcrm:<owner-password>@<host>:<port>/<db>' \
  -v ON_ERROR_STOP=1 -c \
  'ALTER TABLE "dashboard_kpi_overrides"
     ADD COLUMN IF NOT EXISTS "kpiCardsEnabled" BOOLEAN NOT NULL DEFAULT true,
     ADD COLUMN IF NOT EXISTS "leadSourceOverrides" JSONB,
     ADD COLUMN IF NOT EXISTS "confirmedRevenueOverrides" JSONB,
     ADD COLUMN IF NOT EXISTS "topDestinationOverrides" JSONB,
     ADD COLUMN IF NOT EXISTS "staffConversionOverrides" JSONB;'
npx prisma migrate resolve --applied 20261230120000_dashboard_kpi_advanced_overrides \
  --schema apps/api/prisma/schema.prisma
```

Existing saved KPI-card and lead-source overrides are preserved: the new
columns are nullable/defaulted and previously applied migrations are never
edited.

## Lead Page Counts migration (`20261231120000_dashboard_kpi_lead_page_counts`)

Additive single column, owner-run exactly like the sections above:

```bash
psql 'postgresql://travelcrm:<owner-password>@<host>:<port>/<db>' \
  -v ON_ERROR_STOP=1 -c \
  'ALTER TABLE "dashboard_kpi_overrides" ADD COLUMN IF NOT EXISTS "leadPageCountOverrides" JSONB;'
npx prisma migrate resolve --applied 20261231120000_dashboard_kpi_lead_page_counts \
  --schema apps/api/prisma/schema.prisma
```

Existing saved overrides are preserved (nullable column; previously applied
migrations are never edited).

## Verify (as travelcrm_app, the runtime user)

```sql
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_name = 'dashboard_kpi_overrides'
  AND column_name IN (
    'leadSourceOverrides', 'kpiCardsEnabled', 'confirmedRevenueOverrides',
    'topDestinationOverrides', 'staffConversionOverrides', 'leadPageCountOverrides'
  );

SELECT has_table_privilege('travelcrm_app', 'dashboard_kpi_overrides', 'SELECT,INSERT,UPDATE,DELETE');
```

Expected: one row per column above (`jsonb`/`boolean`) and `t`.

## Deploy order

1. Apply the migration (owner) — additive and backward-compatible; the old
   API keeps working without the column.
2. `npm run db:generate` (regenerates the Prisma Client with the new field).
3. Build and deploy the API image (`apps/api/Dockerfile` already runs
   `db:generate` in its builder stage), then the web bundle.
4. Smoke-test as the eligible account: Settings → Dashboard KPI Settings →
   Lead Sources → save → dashboard chart updates; sign in as any other user
   and confirm actual values.

Do not reset the database, transfer object ownership, or grant unrestricted
privileges to `travelcrm_app` at any point.

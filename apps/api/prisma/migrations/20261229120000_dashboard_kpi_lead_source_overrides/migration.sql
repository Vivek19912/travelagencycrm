-- Dashboard KPI overrides: per-lead-source count overrides (additive).
--
-- Production note: in production this table is owned by the database owner
-- (travelcrm) while the application connects as travelcrm_app, which cannot
-- ALTER the table (and does not own the ActivityAction enum either — the
-- previous migration failed for exactly that reason). Apply THIS migration
-- with owner credentials, then the application user needs no new grants:
-- its existing table-level CRUD privileges already cover the new column.
-- See docs/production/DASHBOARD_KPI_OVERRIDES_MIGRATION.md.
-- No enum changes: the existing DASHBOARD_KPI_OVERRIDES_UPDATED / _RESET
-- activity actions are reused.

-- AlterTable (idempotent: safe if the column was already added manually)
ALTER TABLE "dashboard_kpi_overrides" ADD COLUMN IF NOT EXISTS "leadSourceOverrides" JSONB;

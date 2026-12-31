-- Dashboard KPI overrides: Lead Page Counts dataset (additive only).
--
-- Production note: this migration must be run by the table owner
-- (travelcrm), NOT by the application user (travelcrm_app). See
-- docs/production/DASHBOARD_KPI_OVERRIDES_MIGRATION.md for the exact
-- owner-credential instructions. No enum changes; existing saved overrides
-- are preserved (the new column is nullable).

-- AlterTable (idempotent)
ALTER TABLE "dashboard_kpi_overrides" ADD COLUMN IF NOT EXISTS "leadPageCountOverrides" JSONB;

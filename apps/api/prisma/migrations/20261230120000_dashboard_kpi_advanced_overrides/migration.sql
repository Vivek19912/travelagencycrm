-- Dashboard KPI overrides: advanced sections (additive only).
--
-- Production note: this migration must be run by the table owner
-- (travelcrm), NOT by the application user (travelcrm_app), which lacks
-- ALTER privileges on "dashboard_kpi_overrides" (and does not own the
-- ActivityAction enum). See docs/production/DASHBOARD_KPI_OVERRIDES_MIGRATION.md.
-- No enum changes: the existing DASHBOARD_KPI_OVERRIDES_UPDATED / _RESET
-- activity actions are reused. Existing rows keep their saved overrides:
-- kpiCardsEnabled defaults to true, and the previous lead-source column is
-- re-asserted idempotently.

-- AlterTable (idempotent)
ALTER TABLE "dashboard_kpi_overrides"
  ADD COLUMN IF NOT EXISTS "kpiCardsEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "leadSourceOverrides" JSONB,
  ADD COLUMN IF NOT EXISTS "confirmedRevenueOverrides" JSONB,
  ADD COLUMN IF NOT EXISTS "topDestinationOverrides" JSONB,
  ADD COLUMN IF NOT EXISTS "staffConversionOverrides" JSONB;

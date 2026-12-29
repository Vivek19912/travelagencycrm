-- AlterEnum
ALTER TYPE "ActivityAction" ADD VALUE 'DASHBOARD_KPI_OVERRIDES_UPDATED';

-- AlterEnum
ALTER TYPE "ActivityAction" ADD VALUE 'DASHBOARD_KPI_OVERRIDES_RESET';

-- CreateTable
CREATE TABLE "dashboard_kpi_overrides" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "totalLeads" INTEGER,
    "quotations" INTEGER,
    "convertedLeads" INTEGER,
    "hotLeads" INTEGER,
    "conversionRate" DECIMAL(5,1),
    "agencyRevenue" DECIMAL(14,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dashboard_kpi_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dashboard_kpi_overrides_companyId_userId_key" ON "dashboard_kpi_overrides"("companyId", "userId");

-- CreateIndex
CREATE INDEX "dashboard_kpi_overrides_companyId_userId_idx" ON "dashboard_kpi_overrides"("companyId", "userId");

-- AddForeignKey
ALTER TABLE "dashboard_kpi_overrides" ADD CONSTRAINT "dashboard_kpi_overrides_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dashboard_kpi_overrides" ADD CONSTRAINT "dashboard_kpi_overrides_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

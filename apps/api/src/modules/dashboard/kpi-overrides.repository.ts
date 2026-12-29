import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';

/**
 * Tenant- and owner-scoped access to dashboard KPI overrides.
 *
 * Every read/write matches BOTH the company and the user from the verified
 * session (`AuthContext`), never from request input — so one user's overrides
 * can never be read or written through another user's session, and nothing
 * crosses tenants.
 */

export interface KpiOverrideValues {
  enabled: boolean;
  totalLeads: number | null;
  quotations: number | null;
  convertedLeads: number | null;
  conversionRate: number | null;
  agencyRevenue: number | null;
  hotLeads: number | null;
}

type DbClient = Prisma.TransactionClient | typeof prisma;

const emptyValues: KpiOverrideValues = {
  enabled: false,
  totalLeads: null,
  quotations: null,
  convertedLeads: null,
  conversionRate: null,
  agencyRevenue: null,
  hotLeads: null,
};

/** The cleared state: overrides disabled, every KPI shows its actual value. */
export const EMPTY_KPI_OVERRIDE_VALUES: KpiOverrideValues = emptyValues;

export const kpiOverridesRepository = {
  /**
   * Session-identity lookup for eligibility: the email and company as stored
   * on the user row the session points at. Deliberately keyed by the session
   * userId only — the caller compares the returned companyId against the
   * session companyId before trusting it.
   */
  async findUserIdentity(userId: string) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, companyId: true, normalizedEmail: true },
    });
  },

  async findByOwner(companyId: string, userId: string, client: DbClient = prisma) {
    return client.dashboardKpiOverride.findUnique({
      where: { companyId_userId: { companyId, userId } },
    });
  },

  async upsert(
    companyId: string,
    userId: string,
    values: KpiOverrideValues,
    client: DbClient = prisma,
  ) {
    const data = {
      enabled: values.enabled,
      totalLeads: values.totalLeads,
      quotations: values.quotations,
      convertedLeads: values.convertedLeads,
      hotLeads: values.hotLeads,
      conversionRate: values.conversionRate,
      agencyRevenue: values.agencyRevenue,
    };
    return client.dashboardKpiOverride.upsert({
      where: { companyId_userId: { companyId, userId } },
      create: { companyId, userId, ...data },
      update: data,
    });
  },
};

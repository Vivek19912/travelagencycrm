import type {
  DashboardKpiOverrideInput,
  DashboardKpiOverrideValues,
  DashboardKpiOverridesResponse,
} from '@interscale/shared';
import type { AuthContext } from '../../middleware/authenticate.js';
import { prisma } from '../../config/prisma.js';
import { ForbiddenError } from '../../utils/errors.js';
import { activityLogsRepository } from '../activity-logs/activity-logs.repository.js';
import {
  EMPTY_KPI_OVERRIDE_VALUES,
  kpiOverridesRepository,
  type KpiOverrideValues,
} from './kpi-overrides.repository.js';

/**
 * Account-restricted dashboard KPI overrides.
 *
 * Eligibility is an allowlist of account emails, resolved from the USER ROW
 * the verified session points at (never from client input) and cross-checked
 * against the session company. To authorise another account in future, add
 * its email to `DASHBOARD_KPI_OVERRIDE_ELIGIBLE_EMAILS` — no other change is
 * needed. Everyone else, including other owners/admins of the same company,
 * is rejected here at the service layer; hiding UI is not the control.
 */
export const DASHBOARD_KPI_OVERRIDE_ELIGIBLE_EMAILS: readonly string[] = ['ytmanager47@gmail.com'];

export type KpiOverridesRequestContext = {
  ipAddress: string | null;
  userAgent: string | null;
};

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const toResponseValues = (
  row: Awaited<ReturnType<typeof kpiOverridesRepository.findByOwner>>,
): DashboardKpiOverrideValues => {
  if (!row) {
    return {
      totalLeads: null,
      quotations: null,
      convertedLeads: null,
      conversionRate: null,
      agencyRevenue: null,
      hotLeads: null,
    };
  }
  return {
    totalLeads: row.totalLeads,
    quotations: row.quotations,
    convertedLeads: row.convertedLeads,
    conversionRate: row.conversionRate === null ? null : row.conversionRate.toNumber(),
    agencyRevenue: row.agencyRevenue === null ? null : row.agencyRevenue.toFixed(2),
    hotLeads: row.hotLeads,
  };
};

const toResponse = (
  row: Awaited<ReturnType<typeof kpiOverridesRepository.findByOwner>>,
): DashboardKpiOverridesResponse => ({
  eligible: true,
  enabled: row?.enabled ?? false,
  values: toResponseValues(row),
});

const roundPercent = (value: number | null | undefined) =>
  value === null || value === undefined ? null : Number(value.toFixed(1));

const roundMoney = (value: number | null | undefined) =>
  value === null || value === undefined ? null : Number(value.toFixed(2));

export const kpiOverridesService = {
  /** True only when the session user's stored email is allowlisted. */
  async isEligible(auth: AuthContext): Promise<boolean> {
    const user = await kpiOverridesRepository.findUserIdentity(auth.userId);
    if (!user || user.companyId !== auth.companyId) return false;
    return DASHBOARD_KPI_OVERRIDE_ELIGIBLE_EMAILS.map(normalizeEmail).includes(
      normalizeEmail(user.normalizedEmail),
    );
  },

  async assertEligible(auth: AuthContext): Promise<void> {
    if (!(await this.isEligible(auth))) {
      throw new ForbiddenError('Dashboard KPI settings are not authorised for this account.');
    }
  },

  async get(auth: AuthContext): Promise<DashboardKpiOverridesResponse> {
    await this.assertEligible(auth);
    const row = await kpiOverridesRepository.findByOwner(auth.companyId, auth.userId);
    return toResponse(row);
  },

  async save(
    auth: AuthContext,
    input: DashboardKpiOverrideInput,
    context: KpiOverridesRequestContext,
  ): Promise<DashboardKpiOverridesResponse> {
    await this.assertEligible(auth);
    const values: KpiOverrideValues = {
      enabled: input.enabled,
      totalLeads: input.totalLeads ?? null,
      quotations: input.quotations ?? null,
      convertedLeads: input.convertedLeads ?? null,
      conversionRate: roundPercent(input.conversionRate),
      agencyRevenue: roundMoney(input.agencyRevenue),
      hotLeads: input.hotLeads ?? null,
    };
    const row = await prisma.$transaction(async (tx) => {
      const saved = await kpiOverridesRepository.upsert(auth.companyId, auth.userId, values, tx);
      await activityLogsRepository.record(
        auth.tenant,
        {
          actorUserId: auth.userId,
          targetUserId: auth.userId,
          action: 'DASHBOARD_KPI_OVERRIDES_UPDATED',
          entityType: 'DashboardKpiOverride',
          entityId: saved.id,
          metadata: { enabled: values.enabled, ...toResponseValues(saved) },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        },
        tx,
      );
      return saved;
    });
    return toResponse(row);
  },

  /** Clears every override and disables the feature; actual values return. */
  async reset(
    auth: AuthContext,
    context: KpiOverridesRequestContext,
  ): Promise<DashboardKpiOverridesResponse> {
    await this.assertEligible(auth);
    const row = await prisma.$transaction(async (tx) => {
      const saved = await kpiOverridesRepository.upsert(
        auth.companyId,
        auth.userId,
        EMPTY_KPI_OVERRIDE_VALUES,
        tx,
      );
      await activityLogsRepository.record(
        auth.tenant,
        {
          actorUserId: auth.userId,
          targetUserId: auth.userId,
          action: 'DASHBOARD_KPI_OVERRIDES_RESET',
          entityType: 'DashboardKpiOverride',
          entityId: saved.id,
          metadata: { enabled: false, ...toResponseValues(saved) },
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        },
        tx,
      );
      return saved;
    });
    return toResponse(row);
  },

  /**
   * Display-only replacement of KPI numbers for the eligible account.
   * Ineligible users (and eligible users with no active overrides) get the
   * analytics payload untouched apart from `kpiOverridesActive: false`. This
   * runs only inside the dashboard analytics response — reports, exports and
   * every other surface keep the actual calculated values.
   */
  async applyToAnalytics<T extends Record<string, unknown>>(
    auth: AuthContext,
    result: T,
  ): Promise<T & { kpiOverridesActive: boolean }> {
    if (!(await this.isEligible(auth))) return { ...result, kpiOverridesActive: false };
    const row = await kpiOverridesRepository.findByOwner(auth.companyId, auth.userId);
    const values = toResponseValues(row);
    const anyConfigured = Object.values(values).some((value) => value !== null);
    if (!row?.enabled || !anyConfigured) return { ...result, kpiOverridesActive: false };

    // The badge is only raised when an override actually replaced a value
    // that is present in this payload (e.g. Agency Revenue hidden without
    // the financials capability does not count).
    let applied = false;
    const next: Record<string, unknown> = { ...result };
    const leads = result.leads as Record<string, unknown> | undefined;
    if (leads) {
      if (
        values.totalLeads !== null ||
        values.convertedLeads !== null ||
        values.conversionRate !== null ||
        values.hotLeads !== null
      ) {
        applied = true;
      }
      next.leads = {
        ...leads,
        ...(values.totalLeads !== null ? { totalLeads: values.totalLeads } : {}),
        ...(values.convertedLeads !== null ? { convertedLeads: values.convertedLeads } : {}),
        ...(values.conversionRate !== null ? { conversionRate: values.conversionRate } : {}),
        ...(values.hotLeads !== null ? { hotLeads: values.hotLeads } : {}),
      };
    }
    const quotations = result.quotations as Record<string, unknown> | undefined;
    if (quotations) {
      if (values.quotations !== null || values.agencyRevenue !== null) applied = true;
      next.quotations = {
        ...quotations,
        ...(values.quotations !== null ? { totalQuotations: values.quotations } : {}),
        ...(values.agencyRevenue !== null ? { agencyRevenue: values.agencyRevenue } : {}),
      };
    }
    return { ...next, kpiOverridesActive: applied } as T & { kpiOverridesActive: boolean };
  },
};

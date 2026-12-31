import {
  LEAD_PAGE_COUNT_KEYS,
  LEAD_SOURCES,
  labelForLookup,
  type DashboardConfirmedRevenueDataset,
  type DashboardKpiOverrideInput,
  type DashboardKpiOverrideSection,
  type DashboardKpiOverrideValues,
  type DashboardKpiOverridesResponse,
  type DashboardLeadPageCountsDataset,
  type DashboardLeadSourceDataset,
  type DashboardStaffConversionDataset,
  type DashboardTopDestinationDataset,
  type LeadPageCountKey,
  type LeadSourceValue,
} from '@interscale/shared';
import type { AuthContext } from '../../middleware/authenticate.js';
import { prisma } from '../../config/prisma.js';
import { ForbiddenError } from '../../utils/errors.js';
import { activityLogsRepository } from '../activity-logs/activity-logs.repository.js';
import {
  EMPTY_KPI_OVERRIDE_VALUES,
  kpiOverridesRepository,
  leadPageCountsMap,
  leadSourceMapFromDataset,
  parseConfirmedRevenueDataset,
  parseLeadPageCountsDataset,
  parseLeadSourceDataset,
  parseStaffConversionDataset,
  parseTopDestinationDataset,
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
 *
 * Display-only: overrides are applied ONLY inside the dashboard analytics
 * response (see `applyToAnalytics`). Reports, exports and every business
 * record keep the actual values. Sections apply independently, all gated by
 * the master `enabled` toggle.
 */
export const DASHBOARD_KPI_OVERRIDE_ELIGIBLE_EMAILS: readonly string[] = ['ytmanager47@gmail.com'];

export type KpiOverridesRequestContext = {
  ipAddress: string | null;
  userAgent: string | null;
};

type OverrideRow = Awaited<ReturnType<typeof kpiOverridesRepository.findByOwner>>;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const roundPercent = (value: number | null | undefined) =>
  value === null || value === undefined ? null : Number(value.toFixed(1));

const roundMoney = (value: number | null | undefined) =>
  value === null || value === undefined ? null : Number(value.toFixed(2));

const percentOf = (numerator: number, denominator: number) =>
  denominator > 0 ? Number(((numerator / denominator) * 100).toFixed(1)) : 0;

/** Full stored state as override values (unconfigured when no row exists). */
function existingValues(row: OverrideRow): KpiOverrideValues {
  if (!row) return { ...EMPTY_KPI_OVERRIDE_VALUES };
  return {
    enabled: row.enabled,
    kpiCardsEnabled: row.kpiCardsEnabled,
    totalLeads: row.totalLeads,
    quotations: row.quotations,
    convertedLeads: row.convertedLeads,
    conversionRate: row.conversionRate === null ? null : row.conversionRate.toNumber(),
    agencyRevenue: row.agencyRevenue === null ? null : row.agencyRevenue.toNumber(),
    hotLeads: row.hotLeads,
    leadSources: parseLeadSourceDataset(row.leadSourceOverrides),
    confirmedRevenue: parseConfirmedRevenueDataset(row.confirmedRevenueOverrides),
    topDestinations: parseTopDestinationDataset(row.topDestinationOverrides),
    staffConversions: parseStaffConversionDataset(row.staffConversionOverrides),
    leadPageCounts: parseLeadPageCountsDataset(row.leadPageCountOverrides),
  };
}

const toResponseValues = (
  row: OverrideRow,
): DashboardKpiOverrideValues & { leadSources: DashboardKpiOverrideValues['leadSources'] } => {
  const values = existingValues(row);
  return {
    totalLeads: values.totalLeads,
    quotations: values.quotations,
    convertedLeads: values.convertedLeads,
    conversionRate: values.conversionRate,
    agencyRevenue: values.agencyRevenue === null ? null : values.agencyRevenue.toFixed(2),
    hotLeads: values.hotLeads,
    leadSources: leadSourceMapFromDataset(values.leadSources),
  };
};

const toResponse = (row: OverrideRow): DashboardKpiOverridesResponse => {
  const values = existingValues(row);
  const section = <E>(dataset: { enabled: boolean; entries: E[] } | null) => ({
    configured: dataset !== null,
    enabled: dataset?.enabled ?? false,
    entries: dataset?.entries ?? [],
  });
  return {
    eligible: true,
    enabled: values.enabled,
    values: toResponseValues(row),
    sections: {
      kpiCards: { enabled: values.kpiCardsEnabled },
      leadSources: section(values.leadSources),
      confirmedRevenue: section(values.confirmedRevenue),
      topDestinations: section(values.topDestinations),
      staffConversions: section(values.staffConversions),
      leadPageCounts: {
        configured: values.leadPageCounts !== null,
        enabled: values.leadPageCounts?.enabled ?? false,
        counts: leadPageCountsMap(values.leadPageCounts),
      },
    },
  };
};

/** Flat audit metadata for the activity log (display values only). */
const auditMetadata = (row: OverrideRow, section?: DashboardKpiOverrideSection) => {
  const values = existingValues(row);
  return {
    section: section ?? 'all',
    enabled: values.enabled,
    kpiCardsEnabled: values.kpiCardsEnabled,
    totalLeads: values.totalLeads,
    quotations: values.quotations,
    convertedLeads: values.convertedLeads,
    conversionRate: values.conversionRate,
    agencyRevenue: values.agencyRevenue === null ? null : Number(values.agencyRevenue.toFixed(2)),
    hotLeads: values.hotLeads,
    leadSources: Object.fromEntries(
      Object.entries(leadSourceMapFromDataset(values.leadSources)).filter(
        ([, value]) => value !== null,
      ),
    ) as Record<string, number>,
    leadSourceCustomLabels: (values.leadSources?.entries ?? [])
      .filter((entry) => entry.source === null)
      .map((entry) => entry.label),
    confirmedRevenue: values.confirmedRevenue,
    topDestinations: values.topDestinations,
    staffConversions: values.staffConversions,
    leadPageCounts: values.leadPageCounts,
  };
};

/**
 * Normalise the lead-sources input into the stored dataset shape.
 * Absent (`undefined`) preserves the stored section; explicit `null` clears
 * it to unconfigured. The legacy record shape becomes an enabled dataset of
 * source entries.
 */
function normalizeLeadSources(
  input: DashboardKpiOverrideInput['leadSources'],
  existing: DashboardLeadSourceDataset | null,
): DashboardLeadSourceDataset | null {
  if (input === undefined) return existing;
  if (input === null) return null;
  if ('entries' in input) {
    return {
      enabled: input.enabled,
      entries: input.entries.map((entry) => ({
        id: entry.id,
        source: entry.source,
        label: entry.source === null ? (entry.label?.trim() ?? null) : entry.label,
        count: entry.count,
      })),
    };
  }
  const entries = Object.entries(input)
    .filter(([, count]) => count !== null && count !== undefined)
    .map(([source, count]) => ({
      id: `source:${source}`,
      source: source as LeadSourceValue,
      label: null,
      count: count as number,
    }));
  return entries.length ? { enabled: true, entries } : null;
}

function normalizeConfirmed(
  input: DashboardKpiOverrideInput['confirmedRevenue'],
  existing: DashboardConfirmedRevenueDataset | null,
): DashboardConfirmedRevenueDataset | null {
  if (input === undefined) return existing;
  if (input === null) return null;
  return {
    enabled: input.enabled,
    entries: input.entries.map((entry) => ({
      id: entry.id,
      destination: entry.destination.trim(),
      amount: roundMoney(entry.amount) ?? 0,
    })),
  };
}

function normalizeTopDestinations(
  input: DashboardKpiOverrideInput['topDestinations'],
  existing: DashboardTopDestinationDataset | null,
): DashboardTopDestinationDataset | null {
  if (input === undefined) return existing;
  if (input === null) return null;
  return {
    enabled: input.enabled,
    entries: input.entries.map((entry) => ({
      id: entry.id,
      destination: entry.destination.trim(),
      enquiryCount: entry.enquiryCount,
    })),
  };
}

function normalizeLeadPageCounts(
  input: DashboardKpiOverrideInput['leadPageCounts'],
  existing: DashboardLeadPageCountsDataset | null,
): DashboardLeadPageCountsDataset | null {
  if (input === undefined) return existing;
  if (input === null) return null;
  const counts = {} as DashboardLeadPageCountsDataset['counts'];
  for (const key of LEAD_PAGE_COUNT_KEYS) {
    counts[key] = input.counts[key] ?? null;
  }
  return { enabled: input.enabled, counts };
}

function normalizeStaffConversions(
  input: DashboardKpiOverrideInput['staffConversions'],
  existing: DashboardStaffConversionDataset | null,
): DashboardStaffConversionDataset | null {
  if (input === undefined) return existing;
  if (input === null) return null;
  return {
    enabled: input.enabled,
    entries: input.entries.map((entry) => ({
      id: entry.id,
      userId: entry.userId,
      displayName: entry.displayName.trim(),
      totalLeads: entry.totalLeads,
      convertedLeads: entry.convertedLeads,
      conversionRateMode: entry.conversionRateMode,
      conversionRate:
        entry.conversionRateMode === 'MANUAL' ? roundPercent(entry.conversionRate) : null,
    })),
  };
}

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
    const existingRow = await kpiOverridesRepository.findByOwner(auth.companyId, auth.userId);
    const existing = existingValues(existingRow);
    const values: KpiOverrideValues = {
      enabled: input.enabled,
      kpiCardsEnabled: input.kpiCardsEnabled ?? existing.kpiCardsEnabled,
      totalLeads: input.totalLeads ?? null,
      quotations: input.quotations ?? null,
      convertedLeads: input.convertedLeads ?? null,
      conversionRate: roundPercent(input.conversionRate),
      agencyRevenue: roundMoney(input.agencyRevenue),
      hotLeads: input.hotLeads ?? null,
      leadSources: normalizeLeadSources(input.leadSources, existing.leadSources),
      confirmedRevenue: normalizeConfirmed(input.confirmedRevenue, existing.confirmedRevenue),
      topDestinations: normalizeTopDestinations(input.topDestinations, existing.topDestinations),
      staffConversions: normalizeStaffConversions(
        input.staffConversions,
        existing.staffConversions,
      ),
      leadPageCounts: normalizeLeadPageCounts(input.leadPageCounts, existing.leadPageCounts),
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
          metadata: auditMetadata(saved),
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
   * Reset one section (or everything when `section` is omitted) back to its
   * actual values. Other sections keep their saved state untouched.
   */
  async reset(
    auth: AuthContext,
    context: KpiOverridesRequestContext,
    section?: DashboardKpiOverrideSection,
  ): Promise<DashboardKpiOverridesResponse> {
    await this.assertEligible(auth);
    const existingRow = await kpiOverridesRepository.findByOwner(auth.companyId, auth.userId);
    const values: KpiOverrideValues = { ...existingValues(existingRow) };
    switch (section) {
      case 'kpiCards':
        values.kpiCardsEnabled = true;
        values.totalLeads = null;
        values.quotations = null;
        values.convertedLeads = null;
        values.conversionRate = null;
        values.agencyRevenue = null;
        values.hotLeads = null;
        break;
      case 'leadSources':
        values.leadSources = null;
        break;
      case 'confirmedRevenue':
        values.confirmedRevenue = null;
        break;
      case 'topDestinations':
        values.topDestinations = null;
        break;
      case 'staffConversions':
        values.staffConversions = null;
        break;
      case 'leadPageCounts':
        values.leadPageCounts = null;
        break;
      default:
        Object.assign(values, EMPTY_KPI_OVERRIDE_VALUES);
    }
    const row = await prisma.$transaction(async (tx) => {
      const saved = await kpiOverridesRepository.upsert(auth.companyId, auth.userId, values, tx);
      await activityLogsRepository.record(
        auth.tenant,
        {
          actorUserId: auth.userId,
          targetUserId: auth.userId,
          action: 'DASHBOARD_KPI_OVERRIDES_RESET',
          entityType: 'DashboardKpiOverride',
          entityId: saved.id,
          metadata: auditMetadata(saved, section),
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
   * Display-only replacement of the Leads page filter-chip counts for the
   * eligible account. Only the count fields the chips read are touched
   * (`totalLeads`, `byLeadType`, `byLeadStage`); the lead list, filtering,
   * pagination and every other analytics figure keep actual values. The
   * actual chip counts are always echoed as `leadPageCountsActual` so the
   * settings editor can show true placeholders even while overrides apply.
   */
  async applyToLeadAnalytics<
    T extends {
      totalLeads: number;
      byLeadType: Record<string, number>;
      byLeadStage: Record<string, number>;
    },
  >(
    auth: AuthContext,
    result: T,
  ): Promise<
    T & {
      leadPageCountsCustomActive: boolean;
      leadPageCountsActual: Record<LeadPageCountKey, number>;
    }
  > {
    const actual: Record<LeadPageCountKey, number> = {
      all: result.totalLeads,
      fresh: result.byLeadType.FRESH ?? 0,
      hot: result.byLeadType.HOT ?? 0,
      warm: result.byLeadType.WARM ?? 0,
      cold: result.byLeadType.COLD ?? 0,
      newLead: result.byLeadStage.NEW_LEAD ?? 0,
      quotationSent: result.byLeadStage.QUOTATION_SENT ?? 0,
      inNegotiation: result.byLeadStage.IN_NEGOTIATION ?? 0,
      readyToBook: result.byLeadStage.READY_TO_BOOK ?? 0,
      bookingConfirmed: result.byLeadStage.BOOKING_CONFIRMED ?? 0,
      lost: result.byLeadStage.LOST ?? 0,
      cancelled: result.byLeadStage.CANCELLED ?? 0,
      invalid: result.byLeadStage.INVALID ?? 0,
      onHold: result.byLeadStage.ON_HOLD ?? 0,
    };
    const inactive = {
      ...result,
      leadPageCountsCustomActive: false,
      leadPageCountsActual: actual,
    };
    if (!(await this.isEligible(auth))) return inactive;
    const row = await kpiOverridesRepository.findByOwner(auth.companyId, auth.userId);
    if (!row?.enabled) return inactive;
    const dataset = parseLeadPageCountsDataset(row.leadPageCountOverrides);
    if (!dataset?.enabled) return inactive;
    const counts = leadPageCountsMap(dataset);
    if (Object.values(counts).every((value) => value === null)) return inactive;
    const stageKey: Record<string, LeadPageCountKey> = {
      NEW_LEAD: 'newLead',
      QUOTATION_SENT: 'quotationSent',
      IN_NEGOTIATION: 'inNegotiation',
      READY_TO_BOOK: 'readyToBook',
      BOOKING_CONFIRMED: 'bookingConfirmed',
      LOST: 'lost',
      CANCELLED: 'cancelled',
      INVALID: 'invalid',
      ON_HOLD: 'onHold',
    };
    const byLeadType = { ...result.byLeadType };
    const typeKey: Record<string, LeadPageCountKey> = {
      FRESH: 'fresh',
      HOT: 'hot',
      WARM: 'warm',
      COLD: 'cold',
    };
    for (const [type, key] of Object.entries(typeKey)) {
      if (counts[key] !== null) byLeadType[type] = counts[key]!;
    }
    const byLeadStage = { ...result.byLeadStage };
    for (const [stage, key] of Object.entries(stageKey)) {
      if (counts[key] !== null) byLeadStage[stage] = counts[key]!;
    }
    return {
      ...result,
      totalLeads: counts.all ?? result.totalLeads,
      byLeadType,
      byLeadStage,
      leadPageCountsCustomActive: true,
      leadPageCountsActual: actual,
    };
  },

  /**
   * Display-only replacement of dashboard numbers for the eligible account.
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
    if (!row?.enabled) return { ...result, kpiOverridesActive: false };
    const values = existingValues(row);

    // The badge is only raised when an enabled section actually replaced a
    // value that is present in this payload (e.g. a hidden financials card
    // does not count).
    let applied = false;
    const next: Record<string, unknown> = { ...result };

    // 1) KPI cards (independent section toggle).
    if (values.kpiCardsEnabled) {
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
    }

    // 2) Lead Sources chart: effective counts drive counts, percentages,
    // proportions and the centre total (summed by the chart). The Total
    // Leads KPI card above is deliberately untouched by this section.
    const leadSourceRows = result.leadSources as
      Array<{ source: string; label: string; count: number; percentage: number }> | undefined;
    if (leadSourceRows && values.leadSources?.enabled) {
      const effective = new Map<
        string,
        { source: string; label: string; count: number; custom: boolean }
      >();
      for (const sourceRow of leadSourceRows) {
        effective.set(`src:${sourceRow.source}`, {
          source: sourceRow.source,
          label: sourceRow.label,
          count: sourceRow.count,
          custom: false,
        });
      }
      for (const entry of values.leadSources.entries) {
        if (entry.source !== null) {
          const key = `src:${entry.source}`;
          const existing = effective.get(key);
          effective.set(key, {
            source: entry.source,
            label: existing?.label ?? labelForLookup(entry.source),
            count: entry.count,
            custom: false,
          });
        } else {
          effective.set(`custom:${entry.id}`, {
            source: `custom:${entry.id}`,
            label: entry.label ?? 'Custom',
            count: entry.count,
            custom: true,
          });
        }
      }
      const total = [...effective.values()].reduce((sum, entry) => sum + entry.count, 0);
      const canonicalOrder = new Map(LEAD_SOURCES.map((source, index) => [source, index]));
      next.leadSources = [...effective.values()]
        .filter((entry) => entry.count > 0)
        .map((entry) => ({
          source: entry.source,
          label: entry.label,
          count: entry.count,
          percentage: percentOf(entry.count, total),
        }))
        .sort(
          (a, b) =>
            b.count - a.count ||
            (canonicalOrder.get(a.source as LeadSourceValue) ?? LEAD_SOURCES.length) -
              (canonicalOrder.get(b.source as LeadSourceValue) ?? LEAD_SOURCES.length),
        );
      applied = true;
    }

    // 3) Booking Confirmed Amount (Destination Wise): replace the dataset,
    // ranked by amount descending (the chart's existing ordering).
    const confirmedRows = result.confirmedRevenueByDestination as
      Array<{ destination: string; totalAmount: string }> | undefined;
    if (confirmedRows && values.confirmedRevenue?.enabled) {
      next.confirmedRevenueByDestination = [...values.confirmedRevenue.entries]
        .sort((a, b) => b.amount - a.amount || a.destination.localeCompare(b.destination))
        .map((entry) => ({
          destination: entry.destination,
          totalAmount: entry.amount.toFixed(2),
        }));
      applied = true;
    }

    // 4) Top Destination Enquiries: replace and re-rank by enquiry count.
    const topRows = result.topDestinations as
      Array<{ destination: string; enquiryCount: number }> | undefined;
    if (topRows && values.topDestinations?.enabled) {
      next.topDestinations = [...values.topDestinations.entries]
        .sort(
          (a, b) => b.enquiryCount - a.enquiryCount || a.destination.localeCompare(b.destination),
        )
        .map((entry) => ({ destination: entry.destination, enquiryCount: entry.enquiryCount }));
      applied = true;
    }

    // 5) Top Performers — Conversion Rate: effective rates (AUTO from
    // converted/total, MANUAL as configured), ranked by rate descending.
    const staffRows = result.staffConversions as unknown[] | undefined;
    if (staffRows && values.staffConversions?.enabled) {
      next.staffConversions = values.staffConversions.entries
        .map((entry) => ({
          userId: entry.userId ?? entry.id,
          displayName: entry.displayName,
          totalLeads: entry.totalLeads,
          convertedLeads: entry.convertedLeads,
          lostLeads: Math.max(0, entry.totalLeads - entry.convertedLeads),
          conversionRate:
            entry.conversionRateMode === 'MANUAL'
              ? (roundPercent(entry.conversionRate) ?? 0)
              : percentOf(entry.convertedLeads, entry.totalLeads),
        }))
        .sort(
          (a, b) =>
            b.conversionRate - a.conversionRate ||
            b.totalLeads - a.totalLeads ||
            a.displayName.localeCompare(b.displayName),
        )
        .map((entry, index) => ({ ...entry, rank: index + 1 }));
      applied = true;
    }

    return { ...next, kpiOverridesActive: applied } as T & { kpiOverridesActive: boolean };
  },
};

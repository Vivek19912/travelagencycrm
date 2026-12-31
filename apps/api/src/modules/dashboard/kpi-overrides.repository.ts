import { Prisma } from '@prisma/client';
import {
  LEAD_PAGE_COUNT_KEYS,
  LEAD_SOURCES,
  type DashboardConfirmedRevenueDataset,
  type DashboardConfirmedRevenueEntry,
  type DashboardLeadPageCounts,
  type DashboardLeadPageCountsDataset,
  type DashboardLeadSourceDataset,
  type DashboardLeadSourceEntry,
  type DashboardLeadSourceOverrides,
  type DashboardStaffConversionDataset,
  type DashboardStaffConversionEntry,
  type DashboardTopDestinationDataset,
  type DashboardTopDestinationEntry,
  type LeadSourceValue,
} from '@interscale/shared';
import { prisma } from '../../config/prisma.js';

/**
 * Tenant- and owner-scoped access to dashboard KPI overrides.
 *
 * Every read/write matches BOTH the company and the user from the verified
 * session (`AuthContext`), never from request input — so one user's overrides
 * can never be read or written through another user's session, and nothing
 * crosses tenants.
 *
 * Section datasets are stored as JSON. A null column means the section is
 * UNCONFIGURED (actual values shown); `{ enabled, entries: [] }` is an
 * intentionally empty dataset. Parsers below are defensive: rows are only
 * ever written through the validated service, but a hand-edited row must
 * never crash the dashboard.
 */

export interface KpiOverrideValues {
  enabled: boolean;
  kpiCardsEnabled: boolean;
  totalLeads: number | null;
  quotations: number | null;
  convertedLeads: number | null;
  conversionRate: number | null;
  agencyRevenue: number | null;
  hotLeads: number | null;
  leadSources: DashboardLeadSourceDataset | null;
  confirmedRevenue: DashboardConfirmedRevenueDataset | null;
  topDestinations: DashboardTopDestinationDataset | null;
  staffConversions: DashboardStaffConversionDataset | null;
  leadPageCounts: DashboardLeadPageCountsDataset | null;
}

type DbClient = Prisma.TransactionClient | typeof prisma;

const clearedValues: KpiOverrideValues = {
  enabled: false,
  kpiCardsEnabled: true,
  totalLeads: null,
  quotations: null,
  convertedLeads: null,
  conversionRate: null,
  agencyRevenue: null,
  hotLeads: null,
  leadSources: null,
  confirmedRevenue: null,
  topDestinations: null,
  staffConversions: null,
  leadPageCounts: null,
};

/** The cleared state: master off, every section unconfigured (actuals). */
export const EMPTY_KPI_OVERRIDE_VALUES: KpiOverrideValues = clearedValues;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isMoney = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isLabel = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= 120;
const isEntryId = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= 64;

/**
 * Normalise the stored lead-source JSON into a dataset. Handles both the
 * current dataset shape (`{enabled, entries:[...]}`) and the legacy record
 * shape (`{ WEBSITE: 30, REFERRAL: 0 }`) written by the previous feature:
 * legacy non-null entries become source entries in an enabled dataset.
 */
export function parseLeadSourceDataset(
  json: Prisma.JsonValue | null | undefined,
): DashboardLeadSourceDataset | null {
  if (!isRecord(json)) return null;
  if (Array.isArray(json.entries)) {
    const entries: DashboardLeadSourceEntry[] = [];
    for (const raw of json.entries) {
      if (!isRecord(raw) || !isEntryId(raw.id) || !isCount(raw.count)) continue;
      const source =
        typeof raw.source === 'string' && (LEAD_SOURCES as readonly string[]).includes(raw.source)
          ? (raw.source as LeadSourceValue)
          : null;
      const label = typeof raw.label === 'string' && raw.label.trim() !== '' ? raw.label : null;
      if (source === null && label === null) continue;
      entries.push({ id: raw.id, source, label, count: raw.count });
    }
    return { enabled: json.enabled === true, entries };
  }
  // Legacy record shape.
  const entries: DashboardLeadSourceEntry[] = [];
  for (const source of LEAD_SOURCES) {
    const count = json[source];
    if (isCount(count)) entries.push({ id: `source:${source}`, source, label: null, count });
  }
  return entries.length ? { enabled: true, entries } : null;
}

/** Legacy full-map view of the lead-source dataset (null = actual), for compat. */
export function leadSourceMapFromDataset(
  dataset: DashboardLeadSourceDataset | null,
): DashboardLeadSourceOverrides {
  const values = Object.fromEntries(
    LEAD_SOURCES.map((source) => [source, null]),
  ) as DashboardLeadSourceOverrides;
  for (const entry of dataset?.entries ?? []) {
    if (entry.source !== null) values[entry.source] = entry.count;
  }
  return values;
}

/** Back-compat helper: full per-source map (null = actual) from any stored shape. */
export function parseLeadSourceOverrides(
  json: Prisma.JsonValue | null | undefined,
): DashboardLeadSourceOverrides {
  return leadSourceMapFromDataset(parseLeadSourceDataset(json));
}

export function parseConfirmedRevenueDataset(
  json: Prisma.JsonValue | null | undefined,
): DashboardConfirmedRevenueDataset | null {
  if (!isRecord(json) || !Array.isArray(json.entries)) return null;
  const entries: DashboardConfirmedRevenueEntry[] = [];
  for (const raw of json.entries) {
    if (!isRecord(raw) || !isEntryId(raw.id) || !isLabel(raw.destination) || !isMoney(raw.amount))
      continue;
    entries.push({ id: raw.id, destination: raw.destination, amount: raw.amount });
  }
  return { enabled: json.enabled === true, entries };
}

export function parseTopDestinationDataset(
  json: Prisma.JsonValue | null | undefined,
): DashboardTopDestinationDataset | null {
  if (!isRecord(json) || !Array.isArray(json.entries)) return null;
  const entries: DashboardTopDestinationEntry[] = [];
  for (const raw of json.entries) {
    if (
      !isRecord(raw) ||
      !isEntryId(raw.id) ||
      !isLabel(raw.destination) ||
      !isCount(raw.enquiryCount)
    )
      continue;
    entries.push({ id: raw.id, destination: raw.destination, enquiryCount: raw.enquiryCount });
  }
  return { enabled: json.enabled === true, entries };
}

export function parseStaffConversionDataset(
  json: Prisma.JsonValue | null | undefined,
): DashboardStaffConversionDataset | null {
  if (!isRecord(json) || !Array.isArray(json.entries)) return null;
  const entries: DashboardStaffConversionEntry[] = [];
  for (const raw of json.entries) {
    if (
      !isRecord(raw) ||
      !isEntryId(raw.id) ||
      !isLabel(raw.displayName) ||
      !isCount(raw.totalLeads) ||
      !isCount(raw.convertedLeads)
    )
      continue;
    const mode = raw.conversionRateMode === 'MANUAL' ? 'MANUAL' : 'AUTO';
    const rate =
      typeof raw.conversionRate === 'number' &&
      Number.isFinite(raw.conversionRate) &&
      raw.conversionRate >= 0 &&
      raw.conversionRate <= 100
        ? raw.conversionRate
        : null;
    if (mode === 'MANUAL' && rate === null) continue;
    entries.push({
      id: raw.id,
      userId: isEntryId(raw.userId) ? raw.userId : null,
      displayName: raw.displayName,
      totalLeads: raw.totalLeads,
      convertedLeads: raw.convertedLeads,
      conversionRateMode: mode,
      conversionRate: rate,
    });
  }
  return { enabled: json.enabled === true, entries };
}

/** Full lead-page count map from a stored dataset (null per key = actual). */
export function leadPageCountsMap(
  dataset: DashboardLeadPageCountsDataset | null,
): DashboardLeadPageCounts {
  return Object.fromEntries(
    LEAD_PAGE_COUNT_KEYS.map((key) => [key, dataset?.counts[key] ?? null]),
  ) as DashboardLeadPageCounts;
}

export function parseLeadPageCountsDataset(
  json: Prisma.JsonValue | null | undefined,
): DashboardLeadPageCountsDataset | null {
  if (!isRecord(json) || !isRecord(json.counts)) return null;
  const counts = {} as DashboardLeadPageCountsDataset['counts'];
  for (const key of LEAD_PAGE_COUNT_KEYS) {
    const value = json.counts[key];
    counts[key] = isCount(value) ? value : null;
  }
  return { enabled: json.enabled === true, counts };
}

const toJson = <T>(value: T): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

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
      kpiCardsEnabled: values.kpiCardsEnabled,
      totalLeads: values.totalLeads,
      quotations: values.quotations,
      convertedLeads: values.convertedLeads,
      hotLeads: values.hotLeads,
      conversionRate: values.conversionRate,
      agencyRevenue: values.agencyRevenue,
      leadSourceOverrides: values.leadSources === null ? Prisma.DbNull : toJson(values.leadSources),
      confirmedRevenueOverrides:
        values.confirmedRevenue === null ? Prisma.DbNull : toJson(values.confirmedRevenue),
      topDestinationOverrides:
        values.topDestinations === null ? Prisma.DbNull : toJson(values.topDestinations),
      staffConversionOverrides:
        values.staffConversions === null ? Prisma.DbNull : toJson(values.staffConversions),
      leadPageCountOverrides:
        values.leadPageCounts === null ? Prisma.DbNull : toJson(values.leadPageCounts),
    };
    return client.dashboardKpiOverride.upsert({
      where: { companyId_userId: { companyId, userId } },
      create: { companyId, userId, ...data },
      update: data,
    });
  },
};

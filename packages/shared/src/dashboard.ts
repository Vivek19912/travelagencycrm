import { z } from 'zod';
import { LEAD_SOURCES, type LeadSourceValue } from './queries.js';

/**
 * Dashboard period selector (Phase 16).
 *
 * The dashboard is the only surface that supports date-period filtering; the
 * legacy per-module analytics endpoints are unchanged. Ranges are resolved
 * server-side in the company timezone so every metric in one response shares
 * the same window.
 */
export const DASHBOARD_PERIODS = [
  'TODAY',
  'THIS_WEEK',
  'THIS_MONTH',
  'THIS_QUARTER',
  'THIS_YEAR',
  'LAST_30_DAYS',
  'LAST_90_DAYS',
  'ALL_TIME',
  'CUSTOM',
] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export const DASHBOARD_PERIOD_LABELS: Record<DashboardPeriod, string> = {
  TODAY: 'Today',
  THIS_WEEK: 'This week',
  THIS_MONTH: 'This month',
  THIS_QUARTER: 'This quarter',
  THIS_YEAR: 'This year',
  LAST_30_DAYS: 'Last 30 days',
  LAST_90_DAYS: 'Last 90 days',
  ALL_TIME: 'All time',
  CUSTOM: 'Custom range',
};

const optionalDate = z.coerce.date().optional();

/**
 * Shared query schema for both dashboard endpoints. `from`/`to` are only
 * consulted for the CUSTOM period. `limit` bounds the top-N lists.
 *
 * Cross-field rules (CUSTOM requires from+to; from <= to) are enforced
 * server-side in the period resolver so this stays a plain ZodObject that the
 * request-validation middleware accepts.
 */
export const dashboardQuerySchema = z.object({
  period: z.enum(DASHBOARD_PERIODS).default('THIS_YEAR'),
  from: optionalDate,
  to: optionalDate,
  limit: z.coerce.number().int().min(1).max(25).optional(),
});

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

/**
 * Query schema for the Upcoming Travel widgets. Unlike the analytics period
 * (which filters lead creation dates), these ranges filter the lead's
 * planned travel date: `days` counts forward from the start of today in the
 * company timezone, or `from`/`to` give an explicit calendar range.
 */
export const upcomingTravelRanges = ['7', '30', '90'] as const;
export type UpcomingTravelRange = (typeof upcomingTravelRanges)[number];

export const upcomingTravelQuerySchema = z.object({
  days: z.enum(upcomingTravelRanges).default('30'),
  from: optionalDate,
  to: optionalDate,
  limit: z.coerce.number().int().min(1).max(25).optional(),
});

export type UpcomingTravelQuery = z.infer<typeof upcomingTravelQuerySchema>;

/**
 * Dashboard KPI overrides (account-restricted display values).
 *
 * These keys mirror, one-for-one, the KPI cards rendered at the top of the
 * dashboard — no others. A `null` value means "no override: show the actual
 * calculated value". Overrides are display-only: they never feed reports,
 * exports or any business calculation.
 */
export const DASHBOARD_KPI_KEYS = [
  'totalLeads',
  'quotations',
  'convertedLeads',
  'conversionRate',
  'agencyRevenue',
  'hotLeads',
] as const;
export type DashboardKpiKey = (typeof DASHBOARD_KPI_KEYS)[number];

export type DashboardKpiKind = 'count' | 'percent' | 'money';

/** Card label + value kind for every overridable dashboard KPI card. */
export const DASHBOARD_KPI_DEFINITIONS: Record<
  DashboardKpiKey,
  { label: string; kind: DashboardKpiKind }
> = {
  totalLeads: { label: 'Total Leads', kind: 'count' },
  quotations: { label: 'Quotations', kind: 'count' },
  convertedLeads: { label: 'Converted Leads', kind: 'count' },
  conversionRate: { label: 'Conversion Rate', kind: 'percent' },
  agencyRevenue: { label: 'Agency Revenue', kind: 'money' },
  hotLeads: { label: 'Hot Leads', kind: 'count' },
};

const kpiCount = z
  .number()
  .int('Count must be a whole number.')
  .min(0, 'Count cannot be negative.')
  .max(2_147_483_647)
  .nullable()
  .optional();

const kpiPercent = z
  .number()
  .min(0, 'Percentage cannot be negative.')
  .max(100, 'Percentage cannot exceed 100.')
  .nullable()
  .optional();

const kpiMoney = z
  .number()
  .finite('Amount must be a finite number.')
  .min(0, 'Amount cannot be negative.')
  .max(999_999_999_999.99)
  .nullable()
  .optional();

/** One lead-source count override (null = show the actual count). */
const leadSourceCount = z
  .number()
  .int('Count must be a whole number.')
  .min(0, 'Count cannot be negative.')
  .max(2_147_483_647)
  .nullable();

/**
 * Per-source overrides keyed by the STABLE lead-source identifiers from
 * `LEAD_SOURCES` (e.g. `WEBSITE`, `FACEBOOK_ADS`) — never display labels.
 * Every existing source category is supported; missing keys keep actuals.
 * This legacy record shape remains accepted for backward compatibility and
 * is normalised server-side into the dataset shape below.
 */
export const dashboardLeadSourceOverridesSchema = z
  .record(z.enum(LEAD_SOURCES), leadSourceCount)
  .optional();

/** Full per-source override map as returned by the API (null = actual). */
export type DashboardLeadSourceOverrides = Record<LeadSourceValue, number | null>;

// ---------------------------------------------------------------------------
// Advanced section datasets (Lead Sources custom entries, Booking Confirmed
// Amount, Top Destination Enquiries, Top Performers — Conversion Rate).
//
// Each dataset distinguishes three states server-side: an ABSENT/null field
// means "unconfigured" (show actuals), while `{ enabled, entries: [] }` is
// an intentionally empty dataset. Entry `id`s are stable client-generated
// keys (also used for duplicate custom labels and React list identity).
// ---------------------------------------------------------------------------

export const DASHBOARD_KPI_MAX_ENTRIES = 100;

const datasetEntryId = z.string().trim().min(1).max(64);
const datasetLabel = z.string().trim().min(1).max(120);
const datasetCount = z
  .number()
  .int('Count must be a whole number.')
  .min(0, 'Count cannot be negative.')
  .max(2_147_483_647);
const datasetMoney = z
  .number()
  .finite('Amount must be a finite number.')
  .min(0, 'Amount cannot be negative.')
  .max(999_999_999_999.99);
const datasetPercent = z.number().min(0).max(100);

const normalizedLabel = (value: string) => value.trim().toLowerCase();
const hasDuplicate = (values: string[]) => new Set(values).size !== values.length;

/** One lead-source display entry: an existing source (`source` set) or a custom label. */
export const dashboardLeadSourceEntrySchema = z
  .object({
    id: datasetEntryId,
    source: z.enum(LEAD_SOURCES).nullable(),
    label: datasetLabel.nullable(),
    count: datasetCount,
  })
  .refine((entry) => entry.source !== null || (entry.label !== null && entry.label.trim() !== ''), {
    message: 'Custom lead source entries need a label.',
    path: ['label'],
  });

export const dashboardLeadSourceDatasetSchema = z
  .object({
    enabled: z.boolean(),
    entries: z.array(dashboardLeadSourceEntrySchema).max(DASHBOARD_KPI_MAX_ENTRIES),
  })
  .superRefine((dataset, ctx) => {
    if (hasDuplicate(dataset.entries.map((entry) => entry.id))) {
      ctx.addIssue({ code: 'custom', path: ['entries'], message: 'Duplicate lead source entry.' });
    }
    const sources = dataset.entries
      .map((entry) => entry.source)
      .filter((source): source is LeadSourceValue => source !== null);
    if (hasDuplicate(sources)) {
      ctx.addIssue({
        code: 'custom',
        path: ['entries'],
        message: 'Each lead source can only be configured once.',
      });
    }
    const customLabels = dataset.entries
      .filter((entry) => entry.source === null && entry.label)
      .map((entry) => normalizedLabel(entry.label as string));
    if (hasDuplicate(customLabels)) {
      ctx.addIssue({
        code: 'custom',
        path: ['entries'],
        message: 'Custom lead source labels must be unique.',
      });
    }
  });

export type DashboardLeadSourceEntry = z.infer<typeof dashboardLeadSourceEntrySchema>;
export type DashboardLeadSourceDataset = z.infer<typeof dashboardLeadSourceDatasetSchema>;

const destinationDatasetSchema = <E extends z.ZodTypeAny>(entrySchema: E, noun: string) =>
  z
    .object({ enabled: z.boolean(), entries: z.array(entrySchema).max(DASHBOARD_KPI_MAX_ENTRIES) })
    .superRefine((dataset, ctx) => {
      const labels = (dataset.entries as Array<{ destination: string }>).map((entry) =>
        normalizedLabel(entry.destination),
      );
      if (hasDuplicate(labels)) {
        ctx.addIssue({
          code: 'custom',
          path: ['entries'],
          message: `Duplicate ${noun} destination entries are not allowed.`,
        });
      }
      if (hasDuplicate((dataset.entries as Array<{ id: string }>).map((entry) => entry.id))) {
        ctx.addIssue({ code: 'custom', path: ['entries'], message: `Duplicate ${noun} entry.` });
      }
    });

export const dashboardConfirmedRevenueEntrySchema = z.object({
  id: datasetEntryId,
  destination: datasetLabel,
  amount: datasetMoney,
});
export const dashboardConfirmedRevenueDatasetSchema = destinationDatasetSchema(
  dashboardConfirmedRevenueEntrySchema,
  'confirmed amount',
);
export type DashboardConfirmedRevenueEntry = z.infer<typeof dashboardConfirmedRevenueEntrySchema>;
export type DashboardConfirmedRevenueDataset = z.infer<
  typeof dashboardConfirmedRevenueDatasetSchema
>;

export const dashboardTopDestinationEntrySchema = z.object({
  id: datasetEntryId,
  destination: datasetLabel,
  enquiryCount: datasetCount,
});
export const dashboardTopDestinationDatasetSchema = destinationDatasetSchema(
  dashboardTopDestinationEntrySchema,
  'top destination',
);
export type DashboardTopDestinationEntry = z.infer<typeof dashboardTopDestinationEntrySchema>;
export type DashboardTopDestinationDataset = z.infer<typeof dashboardTopDestinationDatasetSchema>;

export const DASHBOARD_STAFF_RATE_MODES = ['AUTO', 'MANUAL'] as const;
export type DashboardStaffRateMode = (typeof DASHBOARD_STAFF_RATE_MODES)[number];

export const dashboardStaffConversionEntrySchema = z
  .object({
    id: datasetEntryId,
    /** Existing employee id, or null for a custom display-only entry. */
    userId: z.string().trim().min(1).max(64).nullable(),
    displayName: datasetLabel,
    totalLeads: datasetCount,
    convertedLeads: datasetCount,
    conversionRateMode: z.enum(DASHBOARD_STAFF_RATE_MODES),
    /** Manual rate (0–100); required in MANUAL mode, ignored in AUTO mode. */
    conversionRate: datasetPercent.nullable().optional(),
  })
  .superRefine((entry, ctx) => {
    if (entry.conversionRateMode === 'AUTO' && entry.convertedLeads > entry.totalLeads) {
      ctx.addIssue({
        code: 'custom',
        path: ['convertedLeads'],
        message: 'Converted leads cannot exceed total leads in automatic mode.',
      });
    }
    if (
      entry.conversionRateMode === 'MANUAL' &&
      (entry.conversionRate === null || entry.conversionRate === undefined)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['conversionRate'],
        message: 'Manual mode needs a conversion rate between 0 and 100.',
      });
    }
  });

export const dashboardStaffConversionDatasetSchema = z
  .object({
    enabled: z.boolean(),
    entries: z.array(dashboardStaffConversionEntrySchema).max(DASHBOARD_KPI_MAX_ENTRIES),
  })
  .superRefine((dataset, ctx) => {
    if (hasDuplicate(dataset.entries.map((entry) => entry.id))) {
      ctx.addIssue({ code: 'custom', path: ['entries'], message: 'Duplicate performer entry.' });
    }
    const userIds = dataset.entries
      .map((entry) => entry.userId)
      .filter((userId): userId is string => userId !== null);
    if (hasDuplicate(userIds)) {
      ctx.addIssue({
        code: 'custom',
        path: ['entries'],
        message: 'Each employee can only be configured once.',
      });
    }
  });

export type DashboardStaffConversionEntry = z.infer<typeof dashboardStaffConversionEntrySchema>;
export type DashboardStaffConversionDataset = z.infer<typeof dashboardStaffConversionDatasetSchema>;

/**
 * Lead Page Counts section: custom values for the count badges (filter
 * chips) on the Leads page. Keys mirror the chips exactly — `all` is the
 * total, the four type keys map to lead types, the rest to lead stages.
 * Display-only: filtering always returns the actual matching records.
 */
export const LEAD_PAGE_COUNT_KEYS = [
  'all',
  'fresh',
  'hot',
  'warm',
  'cold',
  'newLead',
  'quotationSent',
  'inNegotiation',
  'readyToBook',
  'bookingConfirmed',
  'lost',
  'cancelled',
  'invalid',
  'onHold',
] as const;
export type LeadPageCountKey = (typeof LEAD_PAGE_COUNT_KEYS)[number];

export const LEAD_PAGE_COUNT_LABELS: Record<LeadPageCountKey, string> = {
  all: 'All',
  fresh: 'Fresh',
  hot: 'Hot',
  warm: 'Warm',
  cold: 'Cold',
  newLead: 'New Lead',
  quotationSent: 'Quotation Sent',
  inNegotiation: 'In Negotiation',
  readyToBook: 'Ready To Book',
  bookingConfirmed: 'Booking Confirmed',
  lost: 'Lost',
  cancelled: 'Cancelled',
  invalid: 'Invalid',
  onHold: 'On Hold',
};

const leadPageCountValue = z
  .number()
  .int('Count must be a whole number.')
  .min(0, 'Count cannot be negative.')
  .max(2_147_483_647)
  .nullable()
  .optional();

export const dashboardLeadPageCountsSchema = z.object({
  enabled: z.boolean(),
  counts: z.object({
    all: leadPageCountValue,
    fresh: leadPageCountValue,
    hot: leadPageCountValue,
    warm: leadPageCountValue,
    cold: leadPageCountValue,
    newLead: leadPageCountValue,
    quotationSent: leadPageCountValue,
    inNegotiation: leadPageCountValue,
    readyToBook: leadPageCountValue,
    bookingConfirmed: leadPageCountValue,
    lost: leadPageCountValue,
    cancelled: leadPageCountValue,
    invalid: leadPageCountValue,
    onHold: leadPageCountValue,
  }),
});
export type DashboardLeadPageCountsDataset = z.infer<typeof dashboardLeadPageCountsSchema>;
/** Full per-key count map as returned by the API (null = actual). */
export type DashboardLeadPageCounts = Record<LeadPageCountKey, number | null>;

/** Sections that can be enabled/disabled and reset independently. */
export const DASHBOARD_KPI_OVERRIDE_SECTIONS = [
  'kpiCards',
  'leadSources',
  'confirmedRevenue',
  'topDestinations',
  'staffConversions',
  'leadPageCounts',
] as const;
export type DashboardKpiOverrideSection = (typeof DASHBOARD_KPI_OVERRIDE_SECTIONS)[number];

/** Reset payload: omit `section` (or the body) for a global reset. */
export const dashboardKpiOverrideResetSchema = z.object({
  section: z.enum(DASHBOARD_KPI_OVERRIDE_SECTIONS).optional(),
});
export type DashboardKpiOverrideResetInput = z.infer<typeof dashboardKpiOverrideResetSchema>;

/**
 * Save payload for dashboard KPI overrides. Every KPI is optional/nullable;
 * missing or null means that card keeps showing its actual calculated value.
 * Zero is a valid override for every KPI.
 */
export const dashboardKpiOverrideInputSchema = z.object({
  enabled: z.boolean(),
  totalLeads: kpiCount,
  quotations: kpiCount,
  convertedLeads: kpiCount,
  conversionRate: kpiPercent,
  agencyRevenue: kpiMoney,
  hotLeads: kpiCount,
  /** Independent KPI-cards section toggle (defaults to enabled when absent). */
  kpiCardsEnabled: z.boolean().optional(),
  /**
   * Lead Sources section: legacy per-source record (normalised to a dataset
   * server-side) or the dataset shape with custom entries. Absent preserves
   * the stored section; explicit null clears it back to unconfigured.
   */
  leadSources: z
    .union([dashboardLeadSourceDatasetSchema, dashboardLeadSourceOverridesSchema])
    .nullable()
    .optional(),
  confirmedRevenue: dashboardConfirmedRevenueDatasetSchema.nullable().optional(),
  topDestinations: dashboardTopDestinationDatasetSchema.nullable().optional(),
  staffConversions: dashboardStaffConversionDatasetSchema.nullable().optional(),
  leadPageCounts: dashboardLeadPageCountsSchema.nullable().optional(),
});

export type DashboardKpiOverrideInput = z.infer<typeof dashboardKpiOverrideInputSchema>;

/** Normalised override values as returned by the API (money as a 2dp string). */
export interface DashboardKpiOverrideValues {
  totalLeads: number | null;
  quotations: number | null;
  convertedLeads: number | null;
  conversionRate: number | null;
  agencyRevenue: string | null;
  hotLeads: number | null;
  /** Per-source count overrides keyed by stable lead-source identifiers. */
  leadSources: DashboardLeadSourceOverrides;
}

export interface DashboardKpiOverridesResponse {
  eligible: boolean;
  /** Master toggle: when false, no section applies. */
  enabled: boolean;
  values: DashboardKpiOverrideValues;
  /** Per-section state. `configured: false` = unconfigured (show actuals). */
  sections: {
    kpiCards: { enabled: boolean };
    leadSources: { configured: boolean; enabled: boolean; entries: DashboardLeadSourceEntry[] };
    confirmedRevenue: {
      configured: boolean;
      enabled: boolean;
      entries: DashboardConfirmedRevenueEntry[];
    };
    topDestinations: {
      configured: boolean;
      enabled: boolean;
      entries: DashboardTopDestinationEntry[];
    };
    staffConversions: {
      configured: boolean;
      enabled: boolean;
      entries: DashboardStaffConversionEntry[];
    };
    leadPageCounts: {
      configured: boolean;
      enabled: boolean;
      counts: DashboardLeadPageCounts;
    };
  };
}

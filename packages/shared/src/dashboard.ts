import { z } from 'zod';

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
}

export interface DashboardKpiOverridesResponse {
  eligible: boolean;
  enabled: boolean;
  values: DashboardKpiOverrideValues;
}

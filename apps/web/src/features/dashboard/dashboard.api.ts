import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/client';
import type {
  DashboardKpiOverrideInput,
  DashboardKpiOverrideSection,
  DashboardKpiOverridesResponse,
  DashboardPeriod,
} from '@interscale/shared';

export interface DashboardCapabilities {
  canViewLeads: boolean;
  canViewQuotations: boolean;
  canViewBookings: boolean;
  canViewFinancials: boolean;
  canViewVendors: boolean;
  canViewVendorFinancials: boolean;
  canViewFollowUps: boolean;
}

export interface LeadSourceRow {
  source: string;
  label: string;
  count: number;
  percentage: number;
}
export interface DestinationRow {
  destination: string;
  enquiryCount: number;
}
export interface DestinationRevenueRow {
  destination: string;
  totalAmount: string;
}
export interface UpcomingTravelRow {
  id: string;
  customerName: string;
  travelDate: string;
  destination: string;
  leadStage: string;
}
export interface UpcomingTravelSection {
  totalCount: number;
  items: UpcomingTravelRow[];
}
export interface StaffConversionRow {
  userId: string;
  displayName: string;
  totalLeads: number;
  convertedLeads: number;
  lostLeads: number;
  conversionRate: number;
  rank: number;
}
export interface StaffFinancialRow {
  userId: string;
  displayName: string;
  bookingCount: number;
  revenue: string;
  netRevenue: string;
  grossProfit: string;
  netProfit: string;
  marginPercentage: string;
  rank: number;
}

export interface DashboardAnalytics {
  period: { key: DashboardPeriod; from: string | null; to: string | null; timezone: string };
  capabilities: DashboardCapabilities;
  /** True only for the restricted eligible account when custom KPI values are being displayed. */
  kpiOverridesActive?: boolean;
  leads?: {
    totalLeads: number;
    convertedLeads: number;
    lostLeads: number;
    qualifiedLeads: number;
    hotLeads: number;
    quotationRequired: number;
    readyToBook: number;
    conversionRate: number;
    winRate: number;
  };
  quotations?: {
    totalQuotations: number;
    acceptedQuotations: number;
    rejectedQuotations: number;
    quotationAcceptanceRate: number;
    agencyRevenue: string;
  };
  bookings?: {
    totalBookings: number;
    confirmedBookings: number;
    pendingConfirmation: number;
    travelInProgress: number;
    completed: number;
    cancelled: number;
  };
  financials?: {
    totalCustomerAmount: string;
    totalPayable: string;
    customerPaymentsReceived: string;
    customerOutstanding: string;
    totalRefunded: string;
    netRevenue: string;
    totalCost: string;
    totalVendorOutstanding: string;
    grossProfit: string;
    netProfit: string;
    profitMarginPercentage: string;
  };
  leadSources?: LeadSourceRow[];
  topDestinations?: DestinationRow[];
  confirmedRevenueByDestination?: DestinationRevenueRow[];
  staffConversions?: StaffConversionRow[];
  staffFinancials?: StaffFinancialRow[];
}

export interface OperationsSection<T> {
  totalCount: number;
  items: T[];
  viewAllPath: string;
}
export interface DashboardOperations {
  capabilities: DashboardCapabilities;
  priorityFollowUps?: OperationsSection<Record<string, unknown>>;
  nearTravelDates?: OperationsSection<Record<string, unknown>>;
  upcomingTrips?: OperationsSection<Record<string, unknown>>;
  pendingCompletion?: OperationsSection<Record<string, unknown>>;
  clientPaymentsDue?: OperationsSection<Record<string, unknown>>;
  vendorPaymentsDue?: OperationsSection<Record<string, unknown>>;
}

export interface DashboardParams {
  period: DashboardPeriod;
  from?: string;
  to?: string;
  limit?: number;
}

function toQuery(params: DashboardParams) {
  const search = new URLSearchParams({ period: params.period });
  if (params.from) search.set('from', params.from);
  if (params.to) search.set('to', params.to);
  if (params.limit) search.set('limit', String(params.limit));
  return search.toString();
}

export function useDashboardAnalytics(params: DashboardParams) {
  const query = toQuery(params);
  return useQuery({
    queryKey: ['dashboard', 'analytics', query],
    queryFn: ({ signal }) =>
      apiClient.get<DashboardAnalytics>(`/dashboard/analytics?${query}`, signal),
  });
}

export function useDashboardOperations(params: DashboardParams) {
  const query = toQuery(params);
  return useQuery({
    queryKey: ['dashboard', 'operations', query],
    queryFn: ({ signal }) =>
      apiClient.get<DashboardOperations>(`/dashboard/operations?${query}`, signal),
  });
}

export interface UpcomingTravelResponse {
  confirmed: UpcomingTravelSection;
  others: UpcomingTravelSection;
}

const KPI_OVERRIDES_KEY = ['dashboard', 'kpi-overrides'] as const;

/**
 * Dashboard KPI override settings for the restricted eligible account.
 * The endpoint rejects ineligible accounts (403); callers treat a missing
 * `eligible` response as "feature not available" and hide the UI.
 */
export function useDashboardKpiOverrides() {
  return useQuery({
    queryKey: KPI_OVERRIDES_KEY,
    queryFn: ({ signal }) =>
      apiClient.get<DashboardKpiOverridesResponse>('/dashboard/kpi-overrides', signal),
  });
}

export function useSaveDashboardKpiOverrides() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DashboardKpiOverrideInput) =>
      apiClient.put<DashboardKpiOverridesResponse>('/dashboard/kpi-overrides', input),
    onSuccess: (data) => {
      queryClient.setQueryData(KPI_OVERRIDES_KEY, data);
      void queryClient.invalidateQueries({ queryKey: ['dashboard', 'analytics'] });
    },
  });
}

export function useResetDashboardKpiOverrides() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (section?: DashboardKpiOverrideSection) =>
      apiClient.post<DashboardKpiOverridesResponse>(
        '/dashboard/kpi-overrides/reset',
        section ? { section } : {},
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(KPI_OVERRIDES_KEY, data);
      void queryClient.invalidateQueries({ queryKey: ['dashboard', 'analytics'] });
    },
  });
}

export function useDashboardUpcomingTravel() {
  return useQuery({
    queryKey: ['dashboard', 'upcoming-travel'],
    queryFn: ({ signal }) =>
      apiClient.get<UpcomingTravelResponse>('/dashboard/upcoming-travel', signal),
  });
}

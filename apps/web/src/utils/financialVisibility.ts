import { useAuth } from '@/features/auth/AuthProvider';

/**
 * Tenant-aware visibility policy for internal financial UI.
 *
 * Hidden by default for every tenant (including all future tenants).
 * Only the TravelEnfield Holidays company may see the Leads Margin column
 * and the Quotation Builder Net Amount / Margin inputs.
 *
 * The exception is keyed ONLY by the immutable company ID from the
 * authenticated session (`user.company.id`). It never uses email addresses,
 * display names, slugs, roles, permissions, or localStorage.
 *
 * Verified production identity (GET /api/auth/me as travelenfield@gmail.com):
 * - Company: TravelEnfield Holidays
 * - Company ID: 35fa8e36-04f7-4ce7-87c0-7ac23c7f4e64
 * - Slug: travelenfield-holidays (informational only, never used for gating)
 */
export const TRAVEL_ENFIELD_COMPANY_ID = '35fa8e36-04f7-4ce7-87c0-7ac23c7f4e64';

/**
 * Companies explicitly allowed to see internal financial UI.
 * To exempt a future tenant, add its immutable company ID here.
 * New companies are hidden automatically (not in this set).
 */
const FINANCIAL_UI_VISIBLE_COMPANY_IDS = new Set<string>([TRAVEL_ENFIELD_COMPANY_ID]);

/**
 * Pure policy check. Returns true only when the authenticated tenant's
 * company ID is explicitly exempt. Defaults to hidden for undefined, null,
 * empty, unknown, or future company IDs.
 */
export function shouldShowFinancialFields(companyId?: string | null): boolean {
  return Boolean(companyId && FINANCIAL_UI_VISIBLE_COMPANY_IDS.has(companyId));
}

/**
 * React hook for the authenticated tenant.
 * Returns false while auth is loading, when unauthenticated, or when the
 * company identity cannot be confirmed — never flashes financials during
 * loading or tenant switching.
 */
export function useShouldShowFinancialFields(): boolean {
  const { user, isLoading } = useAuth();
  if (isLoading) return false;
  return shouldShowFinancialFields(user?.company?.id);
}

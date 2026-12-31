import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/utils';
import { DashboardKpiSettingsTab } from './DashboardKpiSettingsTab';

const state = vi.hoisted(() => ({
  eligible: true,
  saveMutate: vi.fn(),
  resetMutate: vi.fn(),
}));

// Stable reference: the component seeds its form from this object's identity
// (React Query does the same in production), so the mock must not mint a new
// object on every render.
const kpiData = {
  eligible: true,
  enabled: false,
  values: {
    totalLeads: null,
    quotations: null,
    convertedLeads: null,
    conversionRate: null,
    agencyRevenue: null,
    hotLeads: null,
    leadSources: {
      WEBSITE: null,
      SOCIAL_MEDIA: null,
      FACEBOOK_ADS: null,
      INSTAGRAM_ADS: null,
      GOOGLE_ADS: null,
      WHATSAPP: null,
      PHONE_CALL: null,
      REFERRAL: null,
      WALK_IN: null,
      REPEAT_CUSTOMER: null,
      PARTNER: null,
      OTHER: null,
    },
  },
  sections: {
    kpiCards: { enabled: true },
    leadSources: { configured: false, enabled: false, entries: [] },
    confirmedRevenue: { configured: false, enabled: false, entries: [] },
    topDestinations: { configured: false, enabled: false, entries: [] },
    staffConversions: { configured: false, enabled: false, entries: [] },
    leadPageCounts: {
      configured: false,
      enabled: false,
      counts: {
        all: null,
        fresh: null,
        hot: null,
        warm: null,
        cold: null,
        newLead: null,
        quotationSent: null,
        inNegotiation: null,
        readyToBook: null,
        bookingConfirmed: null,
        lost: null,
        cancelled: null,
        invalid: null,
        onHold: null,
      },
    },
  },
};

vi.mock('@/features/queries/queries.api', () => ({
  useLeadAnalytics: () => ({
    data: {
      leadPageCountsActual: { all: 42, hot: 3, newLead: 40 },
      leadPageCountsCustomActive: false,
    },
  }),
}));

vi.mock('@/features/dashboard/dashboard.api', () => ({
  useDashboardKpiOverrides: () => ({
    isLoading: false,
    data: state.eligible ? kpiData : undefined,
  }),
  useDashboardAnalytics: () => ({
    data: {
      leadSources: [{ source: 'WEBSITE', label: 'Website', count: 2, percentage: 100 }],
      confirmedRevenueByDestination: [{ destination: 'Goa', totalAmount: '100.50' }],
      topDestinations: [{ destination: 'Goa', enquiryCount: 3 }],
      staffConversions: [
        {
          userId: 'u1',
          displayName: 'Asha',
          totalLeads: 4,
          convertedLeads: 2,
          lostLeads: 2,
          conversionRate: 50,
          rank: 1,
        },
      ],
    },
  }),
  useSaveDashboardKpiOverrides: () => ({
    mutate: state.saveMutate,
    isPending: false,
    isSuccess: false,
    error: null,
  }),
  useResetDashboardKpiOverrides: () => ({
    mutate: state.resetMutate,
    isPending: false,
    isSuccess: false,
    error: null,
  }),
}));

vi.mock('@/features/masters/masters.api', () => ({
  useAllDestinations: () => ({ data: { data: [{ id: 'd1', name: 'Goa' }] } }),
}));

vi.mock('@/features/users/users.api', () => ({
  useUsers: () => ({
    data: {
      data: [{ id: 'u1', fullName: 'Asha' }],
      pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
    },
  }),
}));

const savedPayload = () => state.saveMutate.mock.calls[0]?.[0] as Record<string, unknown>;

describe('Dashboard KPI settings tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.eligible = true;
  });

  it('renders nothing for ineligible accounts', () => {
    state.eligible = false;
    renderWithProviders(<DashboardKpiSettingsTab />);
    expect(screen.queryByText('Dashboard KPI Settings')).not.toBeInTheDocument();
  });

  it('renders all six sections', () => {
    renderWithProviders(<DashboardKpiSettingsTab />);
    for (const heading of [
      'KPI Cards',
      'Lead Sources',
      'Booking Confirmed Amount (Destination Wise)',
      'Top Destination Enquiries',
      'Top Performers — Conversion Rate',
      'Lead Page Counts',
    ]) {
      expect(screen.getByText(heading)).toBeInTheDocument();
    }
  });

  it('saves lead page count overrides with actual placeholders, zero valid', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);
    await userEvent.click(screen.getByLabelText('Enable custom KPI values'));
    await userEvent.click(screen.getByLabelText('Enable Lead Page Counts'));
    expect(screen.getByLabelText('All')).toHaveAttribute('placeholder', 'Actual: 42');
    await userEvent.type(screen.getByLabelText('All'), '999');
    await userEvent.type(screen.getByLabelText('Hot'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(savedPayload()).toMatchObject({
      enabled: true,
      leadPageCounts: {
        enabled: true,
        counts: { all: 999, hot: 0, fresh: null, newLead: null },
      },
    });
  });

  it('saves KPI-card and lead-source overrides, treating zero as valid', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);

    await userEvent.click(screen.getByLabelText('Enable custom KPI values'));
    await userEvent.type(screen.getByLabelText('Total Leads'), '999');
    await userEvent.type(screen.getByLabelText('Converted Leads'), '0');
    await userEvent.type(screen.getByLabelText('Conversion Rate'), '12.5');
    await userEvent.type(screen.getByLabelText('Agency Revenue'), '123456.78');
    await userEvent.click(screen.getByLabelText('Enable Lead Sources'));
    await userEvent.type(screen.getByLabelText('Website'), '30');
    await userEvent.type(screen.getByLabelText('Referral'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(savedPayload()).toMatchObject({
      enabled: true,
      kpiCardsEnabled: true,
      totalLeads: 999,
      convertedLeads: 0,
      conversionRate: 12.5,
      agencyRevenue: 123456.78,
      leadSources: {
        enabled: true,
        entries: expect.arrayContaining([
          expect.objectContaining({ source: 'WEBSITE', count: 30 }),
          expect.objectContaining({ source: 'REFERRAL', count: 0 }),
        ]),
      },
    });
    expect(savedPayload().confirmedRevenue).toBeUndefined();
  });

  it('adds custom lead-source, destination and performer entries (incl. manual rate)', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);

    await userEvent.click(screen.getByLabelText('Enable custom KPI values'));
    await userEvent.click(screen.getByLabelText('Enable Lead Sources'));
    await userEvent.click(screen.getByRole('button', { name: 'Add custom source' }));
    await userEvent.type(screen.getByLabelText('Custom lead source label'), 'Partner X');
    await userEvent.type(screen.getByLabelText('Custom lead source count for Partner X'), '7');

    await userEvent.click(
      screen.getByLabelText('Enable Booking Confirmed Amount (Destination Wise)'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add destination amount' }));
    await userEvent.type(screen.getByLabelText('Confirmed amount destination'), 'Custom Place');
    await userEvent.type(screen.getByLabelText('Confirmed amount for Custom Place'), '200');

    await userEvent.click(screen.getByLabelText('Enable Top Performers — Conversion Rate'));
    await userEvent.click(screen.getByRole('button', { name: 'Add performer' }));
    await userEvent.type(
      screen.getByLabelText('Performer display name for entry'),
      'Manual Person',
    );
    await userEvent.type(screen.getByLabelText('Leads for Manual Person'), '10');
    await userEvent.type(screen.getByLabelText('Converted leads for Manual Person'), '5');
    fireEvent.change(screen.getByLabelText('Conversion rate mode for Manual Person'), {
      target: { value: 'MANUAL' },
    });
    await userEvent.type(screen.getByLabelText('Manual conversion rate for Manual Person'), '88.5');

    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    const payload = savedPayload();
    expect(payload.leadSources).toMatchObject({
      enabled: true,
      entries: expect.arrayContaining([
        expect.objectContaining({ source: null, label: 'Partner X', count: 7 }),
      ]),
    });
    expect(payload.confirmedRevenue).toMatchObject({
      enabled: true,
      entries: [expect.objectContaining({ destination: 'Custom Place', amount: 200 })],
    });
    expect(payload.staffConversions).toMatchObject({
      enabled: true,
      entries: [
        expect.objectContaining({
          displayName: 'Manual Person',
          totalLeads: 10,
          convertedLeads: 5,
          conversionRateMode: 'MANUAL',
          conversionRate: 88.5,
        }),
      ],
    });
  });

  it('loads actual destination statistics into the editor', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);
    const loadButtons = screen.getAllByRole('button', { name: 'Load actual values' });
    await userEvent.click(loadButtons[0]!);
    expect(screen.getByLabelText('Confirmed amount destination')).toHaveValue('Goa');
    expect(screen.getByLabelText('Confirmed amount for Goa')).toHaveValue(100.5);
  });

  it('validates out-of-range input before calling the API', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);
    await userEvent.click(screen.getByLabelText('Enable custom KPI values'));
    fireEvent.change(screen.getByLabelText('Conversion Rate'), { target: { value: '101' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('cannot exceed 100');
    expect(state.saveMutate).not.toHaveBeenCalled();
  });

  it('global reset calls the reset mutation without a section', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);
    const resetButtons = screen.getAllByRole('button', { name: 'Reset to Actual Values' });
    await userEvent.click(resetButtons[resetButtons.length - 1]!);
    expect(state.resetMutate).toHaveBeenCalledWith(undefined, expect.anything());
  });

  it('section reset targets only that section', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);
    const resetButtons = screen.getAllByRole('button', { name: 'Reset to Actual Values' });
    // Order: KPI Cards, Lead Sources, Confirmed, Top Destinations, Staff,
    // Lead Page Counts, Global.
    await userEvent.click(resetButtons[1]!);
    expect(state.resetMutate).toHaveBeenCalledWith('leadSources', expect.anything());
    await userEvent.click(resetButtons[5]!);
    expect(state.resetMutate).toHaveBeenCalledWith('leadPageCounts', expect.anything());
  });
});

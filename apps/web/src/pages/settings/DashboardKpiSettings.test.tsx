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

vi.mock('@/features/dashboard/dashboard.api', () => ({
  useDashboardKpiOverrides: () => ({
    isLoading: false,
    data: state.eligible
      ? {
          eligible: true,
          enabled: false,
          values: {
            totalLeads: null,
            quotations: null,
            convertedLeads: null,
            conversionRate: null,
            agencyRevenue: null,
            hotLeads: null,
          },
        }
      : undefined,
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

  it('saves per-KPI overrides, treating zero as a valid value', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);
    expect(screen.getByText('Dashboard KPI Settings')).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('Enable custom KPI values'));
    await userEvent.type(screen.getByLabelText('Total Leads'), '999');
    await userEvent.type(screen.getByLabelText('Converted Leads'), '0');
    await userEvent.type(screen.getByLabelText('Conversion Rate'), '12.5');
    await userEvent.type(screen.getByLabelText('Agency Revenue'), '123456.78');
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(state.saveMutate).toHaveBeenCalledWith({
      enabled: true,
      totalLeads: 999,
      quotations: null,
      convertedLeads: 0,
      conversionRate: 12.5,
      agencyRevenue: 123456.78,
      hotLeads: null,
    });
  });

  it('validates out-of-range input before calling the API', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);
    await userEvent.click(screen.getByLabelText('Enable custom KPI values'));
    fireEvent.change(screen.getByLabelText('Conversion Rate'), { target: { value: '101' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('cannot exceed 100');
    expect(state.saveMutate).not.toHaveBeenCalled();
  });

  it('reset calls the reset mutation', async () => {
    renderWithProviders(<DashboardKpiSettingsTab />);
    await userEvent.click(screen.getByRole('button', { name: 'Reset to Actual Values' }));
    expect(state.resetMutate).toHaveBeenCalledWith(undefined, expect.anything());
  });
});

import { useEffect, useState } from 'react';
import {
  DASHBOARD_KPI_DEFINITIONS,
  DASHBOARD_KPI_KEYS,
  type DashboardKpiKey,
  type DashboardKpiOverrideInput,
} from '@interscale/shared';
import { Button } from '@/components/ui/Button';
import {
  useDashboardKpiOverrides,
  useResetDashboardKpiOverrides,
  useSaveDashboardKpiOverrides,
} from '@/features/dashboard/dashboard.api';

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';
const card = 'rounded-xl border bg-card p-5 shadow-sm space-y-4';

type FormValues = Record<DashboardKpiKey, string>;

const emptyForm: FormValues = {
  totalLeads: '',
  quotations: '',
  convertedLeads: '',
  conversionRate: '',
  agencyRevenue: '',
  hotLeads: '',
};

const stepFor = (key: DashboardKpiKey) => {
  const kind = DASHBOARD_KPI_DEFINITIONS[key].kind;
  return kind === 'count' ? '1' : kind === 'percent' ? '0.1' : '0.01';
};

/** Parse one field into its numeric override (or null when blank), validating per KPI kind. */
function parseField(key: DashboardKpiKey, raw: string): number | null | string {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  const { kind, label } = DASHBOARD_KPI_DEFINITIONS[key];
  if (!Number.isFinite(value)) return `${label} must be a number.`;
  if (kind === 'count' && !Number.isInteger(value)) return `${label} must be a whole number.`;
  if (value < 0) return `${label} cannot be negative.`;
  if (kind === 'percent' && value > 100) return `${label} cannot exceed 100.`;
  return value;
}

/**
 * "Dashboard KPI Settings" — display-only custom values for the dashboard
 * KPI cards, available solely to the server-allowlisted account. The tab is
 * only rendered when the eligibility query succeeds; the API independently
 * rejects everyone else.
 */
export function DashboardKpiSettingsTab() {
  const settings = useDashboardKpiOverrides();
  const save = useSaveDashboardKpiOverrides();
  const reset = useResetDashboardKpiOverrides();
  const [enabled, setEnabled] = useState(false);
  const [values, setValues] = useState<FormValues>(emptyForm);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    const data = settings.data;
    if (!data) return;
    setEnabled(data.enabled);
    setValues({
      totalLeads: data.values.totalLeads?.toString() ?? '',
      quotations: data.values.quotations?.toString() ?? '',
      convertedLeads: data.values.convertedLeads?.toString() ?? '',
      conversionRate: data.values.conversionRate?.toString() ?? '',
      agencyRevenue: data.values.agencyRevenue ?? '',
      hotLeads: data.values.hotLeads?.toString() ?? '',
    });
  }, [settings.data]);

  if (settings.isLoading) return <div className="h-64 animate-pulse rounded-xl bg-card" />;
  if (!settings.data?.eligible) return null;

  const onSave = () => {
    const parsed = {} as Record<DashboardKpiKey, number | null>;
    for (const key of DASHBOARD_KPI_KEYS) {
      const result = parseField(key, values[key]);
      if (typeof result === 'string') {
        setValidationError(result);
        return;
      }
      parsed[key] = result;
    }
    setValidationError(null);
    const payload: DashboardKpiOverrideInput = { enabled, ...parsed };
    save.mutate(payload);
  };

  const onReset = () => {
    setValidationError(null);
    reset.mutate(undefined, {
      onSuccess: () => {
        setEnabled(false);
        setValues(emptyForm);
      },
    });
  };

  return (
    <section className={card}>
      <div>
        <h2 className="font-semibold">Dashboard KPI Settings</h2>
        <p className="mt-1 text-sm text-slate-600">
          Custom values replace the numbers on your dashboard KPI cards only. Actual leads,
          quotations, bookings, payments and reports are never changed. Leave a field blank to keep
          showing the actual calculated value.
        </p>
      </div>

      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <input
          type="checkbox"
          aria-label="Enable custom KPI values"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          className="h-4 w-4 rounded border-slate-300"
        />
        Enable custom KPI values
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        {DASHBOARD_KPI_KEYS.map((key) => (
          <label key={key} className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">
              {DASHBOARD_KPI_DEFINITIONS[key].label}
            </span>
            <input
              aria-label={DASHBOARD_KPI_DEFINITIONS[key].label}
              type="number"
              inputMode="decimal"
              min={0}
              step={stepFor(key)}
              placeholder="Actual value"
              className={input}
              value={values[key]}
              disabled={!enabled}
              onChange={(event) =>
                setValues((current) => ({ ...current, [key]: event.target.value }))
              }
            />
          </label>
        ))}
      </div>

      {validationError && (
        <p className="text-sm text-red-700" role="alert">
          {validationError}
        </p>
      )}
      {(save.error || reset.error) && (
        <p className="text-sm text-red-700" role="alert">
          {save.error?.message || reset.error?.message}
        </p>
      )}
      {(save.isSuccess || reset.isSuccess) && <p className="text-sm text-emerald-700">Saved.</p>}

      <div className="flex flex-wrap gap-2">
        <Button onClick={onSave} isLoading={save.isPending}>
          Save Changes
        </Button>
        <Button variant="secondary" onClick={onReset} isLoading={reset.isPending}>
          Reset to Actual Values
        </Button>
      </div>
    </section>
  );
}

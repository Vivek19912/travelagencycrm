import { useEffect, useState, type ReactNode } from 'react';
import {
  DASHBOARD_KPI_DEFINITIONS,
  DASHBOARD_KPI_KEYS,
  LEAD_PAGE_COUNT_KEYS,
  LEAD_PAGE_COUNT_LABELS,
  LEAD_SOURCES,
  labelForLookup,
  type DashboardKpiKey,
  type DashboardKpiOverrideInput,
  type DashboardKpiOverrideSection,
  type DashboardStaffRateMode,
  type LeadPageCountKey,
  type LeadSourceValue,
} from '@interscale/shared';
import { Button } from '@/components/ui/Button';
import {
  useDashboardAnalytics,
  useDashboardKpiOverrides,
  useResetDashboardKpiOverrides,
  useSaveDashboardKpiOverrides,
} from '@/features/dashboard/dashboard.api';
import { useAllDestinations } from '@/features/masters/masters.api';
import { useUsers } from '@/features/users/users.api';
import { useLeadAnalytics } from '@/features/queries/queries.api';

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';
const card = 'rounded-xl border bg-card p-5 shadow-sm space-y-4';
const sectionCard = 'rounded-lg border border-slate-200 p-4 space-y-3';
const smallButton =
  'rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40';

type FormValues = Record<DashboardKpiKey, string>;
type LeadCountFormValues = Record<LeadPageCountKey, string>;

const emptyLeadCountForm: LeadCountFormValues = Object.fromEntries(
  LEAD_PAGE_COUNT_KEYS.map((key) => [key, '']),
) as LeadCountFormValues;
type LeadSourceFormValues = Record<LeadSourceValue, string>;

const emptyForm: FormValues = {
  totalLeads: '',
  quotations: '',
  convertedLeads: '',
  conversionRate: '',
  agencyRevenue: '',
  hotLeads: '',
};

const emptyLeadSourceForm: LeadSourceFormValues = Object.fromEntries(
  LEAD_SOURCES.map((source) => [source, '']),
) as LeadSourceFormValues;

const newEntryId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const stepFor = (key: DashboardKpiKey) => {
  const kind = DASHBOARD_KPI_DEFINITIONS[key].kind;
  return kind === 'count' ? '1' : kind === 'percent' ? '0.1' : '0.01';
};

/** Parse one KPI field into its numeric override (or null when blank), validating per kind. */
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

function parseCount(raw: string, label: string): number | null | string {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return `${label} must be a number.`;
  if (!Number.isInteger(value)) return `${label} must be a whole number.`;
  if (value < 0) return `${label} cannot be negative.`;
  return value;
}

function parseMoney(raw: string, label: string): number | null | string {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return `${label} must be a number.`;
  if (value < 0) return `${label} cannot be negative.`;
  return value;
}

interface MoneyEntry {
  id: string;
  destination: string;
  amount: string;
}
interface CountEntry {
  id: string;
  destination: string;
  enquiryCount: string;
}
interface CustomLeadEntry {
  id: string;
  label: string;
  count: string;
}
interface StaffEntry {
  id: string;
  userId: string;
  displayName: string;
  totalLeads: string;
  convertedLeads: string;
  mode: DashboardStaffRateMode;
  manualRate: string;
}

function SectionShell({
  title,
  description,
  enabled,
  onToggle,
  masterEnabled,
  onReset,
  resetting,
  onLoadActual,
  children,
}: {
  title: string;
  description?: string;
  enabled: boolean;
  onToggle: (value: boolean) => void;
  masterEnabled: boolean;
  onReset: () => void;
  resetting: boolean;
  onLoadActual?: () => void;
  children: ReactNode;
}) {
  return (
    <section className={sectionCard}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {onLoadActual && (
            <button type="button" className={smallButton} onClick={onLoadActual}>
              Load actual values
            </button>
          )}
          <button type="button" className={smallButton} onClick={onReset} disabled={resetting}>
            Reset to Actual Values
          </button>
        </div>
      </div>
      {description && <p className="text-sm text-slate-600">{description}</p>}
      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <input
          type="checkbox"
          aria-label={`Enable ${title}`}
          checked={enabled}
          disabled={!masterEnabled}
          onChange={(event) => onToggle(event.target.checked)}
          className="h-4 w-4 rounded border-slate-300"
        />
        Enable custom values for this section
      </label>
      {children}
    </section>
  );
}

/**
 * "Dashboard KPI Settings" — display-only custom values for the dashboard,
 * available solely to the server-allowlisted account. The tab is only
 * rendered when the eligibility query succeeds; the API independently
 * rejects everyone else. Five independently toggleable/resettable sections
 * sit under the existing master enable toggle.
 */
export function DashboardKpiSettingsTab() {
  const settings = useDashboardKpiOverrides();
  const analytics = useDashboardAnalytics({ period: 'THIS_YEAR' });
  const destinations = useAllDestinations();
  const employees = useUsers(new URLSearchParams('pageSize=100'));
  const save = useSaveDashboardKpiOverrides();
  const reset = useResetDashboardKpiOverrides();

  const [enabled, setEnabled] = useState(false);
  const [values, setValues] = useState<FormValues>(emptyForm);
  const [kpiCardsEnabled, setKpiCardsEnabled] = useState(true);

  const [leadEnabled, setLeadEnabled] = useState(false);
  const [leadConfigured, setLeadConfigured] = useState(false);
  const [leadCounts, setLeadCounts] = useState<LeadSourceFormValues>(emptyLeadSourceForm);
  const [leadCustoms, setLeadCustoms] = useState<CustomLeadEntry[]>([]);

  const [confirmedEntries, setConfirmedEntries] = useState<MoneyEntry[]>([]);
  const [confirmedEnabled, setConfirmedEnabled] = useState(false);
  const [confirmedConfigured, setConfirmedConfigured] = useState(false);

  const [topEntries, setTopEntries] = useState<CountEntry[]>([]);
  const [topEnabled, setTopEnabled] = useState(false);
  const [topConfigured, setTopConfigured] = useState(false);

  const [staffEntries, setStaffEntries] = useState<StaffEntry[]>([]);
  const [staffEnabled, setStaffEnabled] = useState(false);
  const [staffConfigured, setStaffConfigured] = useState(false);

  const leadAnalytics = useLeadAnalytics(new URLSearchParams());
  const [leadCountValues, setLeadCountValues] = useState<LeadCountFormValues>(emptyLeadCountForm);
  const [leadCountEnabled, setLeadCountEnabled] = useState(false);
  const [leadCountConfigured, setLeadCountConfigured] = useState(false);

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
    setKpiCardsEnabled(data.sections?.kpiCards.enabled ?? true);

    const sections = data.sections;
    setLeadConfigured(sections?.leadSources.configured ?? false);
    setLeadEnabled(sections?.leadSources.enabled ?? false);
    setLeadCounts(
      Object.fromEntries(
        LEAD_SOURCES.map((source) => [source, data.values.leadSources?.[source]?.toString() ?? '']),
      ) as LeadSourceFormValues,
    );
    setLeadCustoms(
      (sections?.leadSources.entries ?? [])
        .filter((entry) => entry.source === null)
        .map((entry) => ({ id: entry.id, label: entry.label ?? '', count: String(entry.count) })),
    );

    setConfirmedConfigured(sections?.confirmedRevenue.configured ?? false);
    setConfirmedEnabled(sections?.confirmedRevenue.enabled ?? false);
    setConfirmedEntries(
      (sections?.confirmedRevenue.entries ?? []).map((entry) => ({
        id: entry.id,
        destination: entry.destination,
        amount: String(entry.amount),
      })),
    );

    setTopConfigured(sections?.topDestinations.configured ?? false);
    setTopEnabled(sections?.topDestinations.enabled ?? false);
    setTopEntries(
      (sections?.topDestinations.entries ?? []).map((entry) => ({
        id: entry.id,
        destination: entry.destination,
        enquiryCount: String(entry.enquiryCount),
      })),
    );

    setStaffConfigured(sections?.staffConversions.configured ?? false);
    setStaffEnabled(sections?.staffConversions.enabled ?? false);
    setStaffEntries(
      (sections?.staffConversions.entries ?? []).map((entry) => ({
        id: entry.id,
        userId: entry.userId ?? '',
        displayName: entry.displayName,
        totalLeads: String(entry.totalLeads),
        convertedLeads: String(entry.convertedLeads),
        mode: entry.conversionRateMode,
        manualRate: entry.conversionRate?.toString() ?? '',
      })),
    );

    setLeadCountConfigured(sections?.leadPageCounts.configured ?? false);
    setLeadCountEnabled(sections?.leadPageCounts.enabled ?? false);
    setLeadCountValues(
      Object.fromEntries(
        LEAD_PAGE_COUNT_KEYS.map((key) => [
          key,
          sections?.leadPageCounts.counts[key]?.toString() ?? '',
        ]),
      ) as LeadCountFormValues,
    );
  }, [settings.data]);

  if (settings.isLoading) return <div className="h-64 animate-pulse rounded-xl bg-card" />;
  if (!settings.data?.eligible) return null;

  const actualLeadCount = (source: LeadSourceValue) =>
    analytics.data?.leadSources?.find((row) => row.source === source)?.count;
  const actualLeadPageCount = (key: LeadPageCountKey) =>
    leadAnalytics.data?.leadPageCountsActual?.[key];
  const destinationOptions = (destinations.data?.data ?? []).map((destination) => destination.name);
  const employeeOptions = employees.data?.data ?? [];

  const sectionReset = (section: DashboardKpiOverrideSection, clear: () => void) =>
    reset.mutate(section, { onSuccess: clear });

  const onSave = () => {
    const fail = (message: string) => setValidationError(message);

    const parsed = {} as Record<DashboardKpiKey, number | null>;
    for (const key of DASHBOARD_KPI_KEYS) {
      const result = parseField(key, values[key]);
      if (typeof result === 'string') return fail(result);
      parsed[key] = result;
    }

    // Lead Sources: fixed sources + custom display-only entries.
    const leadEntryList: Array<{
      id: string;
      source: LeadSourceValue | null;
      label: string | null;
      count: number;
    }> = [];
    for (const source of LEAD_SOURCES) {
      const result = parseCount(leadCounts[source], labelForLookup(source));
      if (typeof result === 'string') return fail(result);
      if (result !== null)
        leadEntryList.push({ id: `source:${source}`, source, label: null, count: result });
    }
    const customLabels = new Set<string>();
    for (const custom of leadCustoms) {
      const label = custom.label.trim();
      if (!label && !custom.count.trim()) continue;
      if (!label) return fail('Custom lead source label is required.');
      const normalized = label.toLowerCase();
      if (customLabels.has(normalized)) return fail('Custom lead source labels must be unique.');
      customLabels.add(normalized);
      const result = parseCount(custom.count, label);
      if (typeof result === 'string') return fail(result);
      if (result === null) return fail(`${label} needs a count.`);
      leadEntryList.push({ id: custom.id, source: null, label, count: result });
    }

    // Booking Confirmed Amount entries.
    const confirmedList: Array<{ id: string; destination: string; amount: number }> = [];
    const confirmedSeen = new Set<string>();
    for (const entry of confirmedEntries) {
      const destination = entry.destination.trim();
      if (!destination && !entry.amount.trim()) continue;
      if (!destination) return fail('Destination name is required for every amount row.');
      const normalized = destination.toLowerCase();
      if (confirmedSeen.has(normalized))
        return fail('Duplicate destination entries are not allowed.');
      confirmedSeen.add(normalized);
      const amount = parseMoney(entry.amount, destination);
      if (typeof amount === 'string') return fail(amount);
      if (amount === null) return fail(`${destination} needs an amount.`);
      confirmedList.push({ id: entry.id, destination, amount });
    }

    // Top Destination Enquiries entries.
    const topList: Array<{ id: string; destination: string; enquiryCount: number }> = [];
    const topSeen = new Set<string>();
    for (const entry of topEntries) {
      const destination = entry.destination.trim();
      if (!destination && !entry.enquiryCount.trim()) continue;
      if (!destination) return fail('Destination name is required for every enquiries row.');
      const normalized = destination.toLowerCase();
      if (topSeen.has(normalized)) return fail('Duplicate destination entries are not allowed.');
      topSeen.add(normalized);
      const count = parseCount(entry.enquiryCount, destination);
      if (typeof count === 'string') return fail(count);
      if (count === null) return fail(`${destination} needs an enquiry count.`);
      topList.push({ id: entry.id, destination, enquiryCount: count });
    }

    // Top Performers entries.
    const staffList: NonNullable<DashboardKpiOverrideInput['staffConversions']>['entries'] = [];
    const staffUsers = new Set<string>();
    for (const entry of staffEntries) {
      const displayName = entry.displayName.trim();
      if (!displayName && !entry.totalLeads.trim() && !entry.convertedLeads.trim()) continue;
      if (!displayName) return fail('Performer display name is required.');
      if (entry.userId) {
        if (staffUsers.has(entry.userId)) return fail('Each employee can only be configured once.');
        staffUsers.add(entry.userId);
      }
      const total = parseCount(entry.totalLeads, `${displayName} leads`);
      if (typeof total === 'string') return fail(total);
      const converted = parseCount(entry.convertedLeads, `${displayName} converted`);
      if (typeof converted === 'string') return fail(converted);
      if (total === null || converted === null)
        return fail(`${displayName} needs leads and converted counts.`);
      let manualRate: number | null = null;
      if (entry.mode === 'MANUAL') {
        const rate = parseMoney(entry.manualRate, `${displayName} conversion rate`);
        if (typeof rate === 'string') return fail(rate);
        if (rate === null || rate > 100)
          return fail(`${displayName} manual conversion rate must be between 0 and 100.`);
        manualRate = rate;
      } else if (converted > total) {
        return fail(`${displayName}: converted leads cannot exceed total leads in automatic mode.`);
      }
      staffList.push({
        id: entry.id,
        userId: entry.userId || null,
        displayName,
        totalLeads: total,
        convertedLeads: converted,
        conversionRateMode: entry.mode,
        conversionRate: manualRate,
      });
    }

    // Lead Page Counts: per-chip badge counts (blank = actual, 0 = valid).
    const leadPageCounts = {} as Record<LeadPageCountKey, number | null>;
    let hasLeadPageCountValue = false;
    for (const key of LEAD_PAGE_COUNT_KEYS) {
      const result = parseCount(leadCountValues[key], LEAD_PAGE_COUNT_LABELS[key]);
      if (typeof result === 'string') return fail(result);
      leadPageCounts[key] = result;
      if (result !== null) hasLeadPageCountValue = true;
    }

    setValidationError(null);
    const payload: DashboardKpiOverrideInput = {
      enabled,
      kpiCardsEnabled,
      ...parsed,
      leadSources:
        leadConfigured || leadEntryList.length
          ? { enabled: leadEnabled, entries: leadEntryList }
          : undefined,
      confirmedRevenue:
        confirmedConfigured || confirmedList.length
          ? { enabled: confirmedEnabled, entries: confirmedList }
          : undefined,
      topDestinations:
        topConfigured || topList.length ? { enabled: topEnabled, entries: topList } : undefined,
      staffConversions:
        staffConfigured || staffList.length
          ? { enabled: staffEnabled, entries: staffList }
          : undefined,
      leadPageCounts:
        leadCountConfigured || hasLeadPageCountValue
          ? { enabled: leadCountEnabled, counts: leadPageCounts }
          : undefined,
    };
    save.mutate(payload);
  };

  const onGlobalReset = () =>
    reset.mutate(undefined, {
      onSuccess: () => {
        setEnabled(false);
        setKpiCardsEnabled(true);
        setValues(emptyForm);
        setLeadCounts(emptyLeadSourceForm);
        setLeadCustoms([]);
        setLeadEnabled(false);
        setLeadConfigured(false);
        setConfirmedEntries([]);
        setConfirmedEnabled(false);
        setConfirmedConfigured(false);
        setTopEntries([]);
        setTopEnabled(false);
        setTopConfigured(false);
        setStaffEntries([]);
        setStaffEnabled(false);
        setStaffConfigured(false);
        setLeadCountValues(emptyLeadCountForm);
        setLeadCountEnabled(false);
        setLeadCountConfigured(false);
      },
    });

  const destinationField = (
    value: string,
    onChange: (value: string) => void,
    ariaLabel: string,
    disabled: boolean,
  ) => (
    <input
      aria-label={ariaLabel}
      className={input}
      list="kpi-destination-options"
      placeholder="Destination or custom label"
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  );

  return (
    <section className={card}>
      <div>
        <h2 className="font-semibold">Dashboard KPI Settings</h2>
        <p className="mt-1 text-sm text-slate-600">
          Custom values replace displayed dashboard numbers only. Actual leads, quotations,
          bookings, payments, employees, destinations and reports are never changed. Leave a field
          blank to keep showing the actual calculated value.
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

      <datalist id="kpi-destination-options">
        {destinationOptions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {/* 1 — KPI Cards */}
      <SectionShell
        title="KPI Cards"
        enabled={kpiCardsEnabled}
        onToggle={setKpiCardsEnabled}
        masterEnabled={enabled}
        resetting={reset.isPending}
        onReset={() =>
          sectionReset('kpiCards', () => {
            setKpiCardsEnabled(true);
            setValues(emptyForm);
          })
        }
      >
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
                disabled={!enabled || !kpiCardsEnabled}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [key]: event.target.value }))
                }
              />
            </label>
          ))}
        </div>
      </SectionShell>

      {/* 2 — Lead Sources */}
      <SectionShell
        title="Lead Sources"
        description="Counts for the dashboard Lead Sources chart. Percentages, proportions and the centre total are recalculated automatically. This does not change the Total Leads card."
        enabled={leadEnabled}
        onToggle={setLeadEnabled}
        masterEnabled={enabled}
        resetting={reset.isPending}
        onReset={() =>
          sectionReset('leadSources', () => {
            setLeadCounts(emptyLeadSourceForm);
            setLeadCustoms([]);
            setLeadConfigured(false);
            setLeadEnabled(false);
          })
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {LEAD_SOURCES.map((source) => (
            <label key={source} className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700">{labelForLookup(source)}</span>
              <input
                aria-label={labelForLookup(source)}
                type="number"
                inputMode="numeric"
                min={0}
                step="1"
                placeholder={
                  actualLeadCount(source) !== undefined
                    ? `Actual: ${actualLeadCount(source)}`
                    : 'Actual value'
                }
                className={input}
                value={leadCounts[source]}
                disabled={!enabled || !leadEnabled}
                onChange={(event) =>
                  setLeadCounts((current) => ({ ...current, [source]: event.target.value }))
                }
              />
            </label>
          ))}
        </div>
        {leadCustoms.map((custom) => (
          <div key={custom.id} className="flex flex-wrap items-end gap-2">
            <label className="block min-w-40 flex-1 space-y-1 text-sm">
              <span className="font-medium text-slate-700">Custom source label</span>
              <input
                aria-label="Custom lead source label"
                className={input}
                placeholder="Custom label"
                value={custom.label}
                disabled={!enabled || !leadEnabled}
                onChange={(event) =>
                  setLeadCustoms((current) =>
                    current.map((entry) =>
                      entry.id === custom.id ? { ...entry, label: event.target.value } : entry,
                    ),
                  )
                }
              />
            </label>
            <label className="block w-32 space-y-1 text-sm">
              <span className="font-medium text-slate-700">Count</span>
              <input
                aria-label={`Custom lead source count for ${custom.label || 'entry'}`}
                type="number"
                inputMode="numeric"
                min={0}
                step="1"
                className={input}
                value={custom.count}
                disabled={!enabled || !leadEnabled}
                onChange={(event) =>
                  setLeadCustoms((current) =>
                    current.map((entry) =>
                      entry.id === custom.id ? { ...entry, count: event.target.value } : entry,
                    ),
                  )
                }
              />
            </label>
            <button
              type="button"
              className={smallButton}
              aria-label={`Remove custom lead source ${custom.label || custom.id}`}
              disabled={!enabled || !leadEnabled}
              onClick={() =>
                setLeadCustoms((current) => current.filter((entry) => entry.id !== custom.id))
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className={smallButton}
          disabled={!enabled || !leadEnabled || leadCustoms.length >= 100}
          onClick={() => {
            setLeadConfigured(true);
            setLeadCustoms((current) => [...current, { id: newEntryId(), label: '', count: '' }]);
          }}
        >
          Add custom source
        </button>
      </SectionShell>

      {/* 3 — Booking Confirmed Amount (Destination Wise) */}
      <SectionShell
        title="Booking Confirmed Amount (Destination Wise)"
        description="Destination-wise confirmed amounts shown in the dashboard chart. Display-only — no bookings or financial records are created."
        enabled={confirmedEnabled}
        onToggle={setConfirmedEnabled}
        masterEnabled={enabled}
        resetting={reset.isPending}
        onReset={() =>
          sectionReset('confirmedRevenue', () => {
            setConfirmedEntries([]);
            setConfirmedConfigured(false);
            setConfirmedEnabled(false);
          })
        }
        onLoadActual={() => {
          setConfirmedConfigured(true);
          setConfirmedEntries(
            (analytics.data?.confirmedRevenueByDestination ?? []).map((row) => ({
              id: newEntryId(),
              destination: row.destination,
              amount: row.totalAmount,
            })),
          );
        }}
      >
        {confirmedEntries.map((entry) => (
          <div key={entry.id} className="flex flex-wrap items-end gap-2">
            <label className="block min-w-40 flex-1 space-y-1 text-sm">
              <span className="font-medium text-slate-700">Destination</span>
              {destinationField(
                entry.destination,
                (value) =>
                  setConfirmedEntries((current) =>
                    current.map((item) =>
                      item.id === entry.id ? { ...item, destination: value } : item,
                    ),
                  ),
                'Confirmed amount destination',
                !enabled || !confirmedEnabled,
              )}
            </label>
            <label className="block w-40 space-y-1 text-sm">
              <span className="font-medium text-slate-700">Amount (₹)</span>
              <input
                aria-label={`Confirmed amount for ${entry.destination || 'entry'}`}
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                className={input}
                value={entry.amount}
                disabled={!enabled || !confirmedEnabled}
                onChange={(event) =>
                  setConfirmedEntries((current) =>
                    current.map((item) =>
                      item.id === entry.id ? { ...item, amount: event.target.value } : item,
                    ),
                  )
                }
              />
            </label>
            <button
              type="button"
              className={smallButton}
              aria-label={`Remove confirmed amount ${entry.destination || entry.id}`}
              disabled={!enabled || !confirmedEnabled}
              onClick={() =>
                setConfirmedEntries((current) => current.filter((item) => item.id !== entry.id))
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className={smallButton}
          disabled={!enabled || !confirmedEnabled || confirmedEntries.length >= 100}
          onClick={() => {
            setConfirmedConfigured(true);
            setConfirmedEntries((current) => [
              ...current,
              { id: newEntryId(), destination: '', amount: '' },
            ]);
          }}
        >
          Add destination amount
        </button>
      </SectionShell>

      {/* 4 — Top Destination Enquiries */}
      <SectionShell
        title="Top Destination Enquiries"
        description="Destination enquiry counts for the dashboard chart, ranked automatically by count. Display-only — no leads are created or changed."
        enabled={topEnabled}
        onToggle={setTopEnabled}
        masterEnabled={enabled}
        resetting={reset.isPending}
        onReset={() =>
          sectionReset('topDestinations', () => {
            setTopEntries([]);
            setTopConfigured(false);
            setTopEnabled(false);
          })
        }
        onLoadActual={() => {
          setTopConfigured(true);
          setTopEntries(
            (analytics.data?.topDestinations ?? []).map((row) => ({
              id: newEntryId(),
              destination: row.destination,
              enquiryCount: String(row.enquiryCount),
            })),
          );
        }}
      >
        {topEntries.map((entry) => (
          <div key={entry.id} className="flex flex-wrap items-end gap-2">
            <label className="block min-w-40 flex-1 space-y-1 text-sm">
              <span className="font-medium text-slate-700">Destination</span>
              {destinationField(
                entry.destination,
                (value) =>
                  setTopEntries((current) =>
                    current.map((item) =>
                      item.id === entry.id ? { ...item, destination: value } : item,
                    ),
                  ),
                'Top destination enquiry destination',
                !enabled || !topEnabled,
              )}
            </label>
            <label className="block w-40 space-y-1 text-sm">
              <span className="font-medium text-slate-700">Enquiries</span>
              <input
                aria-label={`Enquiry count for ${entry.destination || 'entry'}`}
                type="number"
                inputMode="numeric"
                min={0}
                step="1"
                className={input}
                value={entry.enquiryCount}
                disabled={!enabled || !topEnabled}
                onChange={(event) =>
                  setTopEntries((current) =>
                    current.map((item) =>
                      item.id === entry.id ? { ...item, enquiryCount: event.target.value } : item,
                    ),
                  )
                }
              />
            </label>
            <button
              type="button"
              className={smallButton}
              aria-label={`Remove top destination ${entry.destination || entry.id}`}
              disabled={!enabled || !topEnabled}
              onClick={() =>
                setTopEntries((current) => current.filter((item) => item.id !== entry.id))
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className={smallButton}
          disabled={!enabled || !topEnabled || topEntries.length >= 100}
          onClick={() => {
            setTopConfigured(true);
            setTopEntries((current) => [
              ...current,
              { id: newEntryId(), destination: '', enquiryCount: '' },
            ]);
          }}
        >
          Add destination enquiry
        </button>
      </SectionShell>

      {/* 5 — Top Performers — Conversion Rate */}
      <SectionShell
        title="Top Performers — Conversion Rate"
        description="Performer leads, conversions and rates, ranked automatically by effective conversion rate. Display-only — no employee accounts or performance records are created or changed."
        enabled={staffEnabled}
        onToggle={setStaffEnabled}
        masterEnabled={enabled}
        resetting={reset.isPending}
        onReset={() =>
          sectionReset('staffConversions', () => {
            setStaffEntries([]);
            setStaffConfigured(false);
            setStaffEnabled(false);
          })
        }
        onLoadActual={() => {
          setStaffConfigured(true);
          setStaffEntries(
            (analytics.data?.staffConversions ?? []).map((row) => ({
              id: newEntryId(),
              userId: row.userId,
              displayName: row.displayName,
              totalLeads: String(row.totalLeads),
              convertedLeads: String(row.convertedLeads),
              mode: 'AUTO' as DashboardStaffRateMode,
              manualRate: '',
            })),
          );
        }}
      >
        {staffEntries.map((entry) => {
          const total = Number(entry.totalLeads);
          const converted = Number(entry.convertedLeads);
          const autoRate =
            Number.isFinite(total) && total > 0 && Number.isFinite(converted)
              ? Number(((converted / total) * 100).toFixed(1))
              : 0;
          const update = (patch: Partial<StaffEntry>) =>
            setStaffEntries((current) =>
              current.map((item) => (item.id === entry.id ? { ...item, ...patch } : item)),
            );
          return (
            <div key={entry.id} className="space-y-2 rounded-lg border border-slate-100 p-3">
              <div className="flex flex-wrap items-end gap-2">
                <label className="block min-w-40 flex-1 space-y-1 text-sm">
                  <span className="font-medium text-slate-700">Employee</span>
                  <select
                    aria-label={`Employee for ${entry.displayName || 'performer'}`}
                    className={input}
                    value={entry.userId}
                    disabled={!enabled || !staffEnabled}
                    onChange={(event) => {
                      const userId = event.target.value;
                      const employee = employeeOptions.find((option) => option.id === userId);
                      update({ userId, displayName: employee?.fullName ?? entry.displayName });
                    }}
                  >
                    <option value="">Custom entry</option>
                    {employeeOptions.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.fullName}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block min-w-40 flex-1 space-y-1 text-sm">
                  <span className="font-medium text-slate-700">Display name</span>
                  <input
                    aria-label={`Performer display name for ${entry.displayName || 'entry'}`}
                    className={input}
                    placeholder="Display name"
                    value={entry.displayName}
                    disabled={!enabled || !staffEnabled}
                    onChange={(event) => update({ displayName: event.target.value })}
                  />
                </label>
                <button
                  type="button"
                  className={smallButton}
                  aria-label={`Remove performer ${entry.displayName || entry.id}`}
                  disabled={!enabled || !staffEnabled}
                  onClick={() =>
                    setStaffEntries((current) => current.filter((item) => item.id !== entry.id))
                  }
                >
                  Remove
                </button>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <label className="block w-32 space-y-1 text-sm">
                  <span className="font-medium text-slate-700">Leads</span>
                  <input
                    aria-label={`Leads for ${entry.displayName || 'entry'}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step="1"
                    className={input}
                    value={entry.totalLeads}
                    disabled={!enabled || !staffEnabled}
                    onChange={(event) => update({ totalLeads: event.target.value })}
                  />
                </label>
                <label className="block w-32 space-y-1 text-sm">
                  <span className="font-medium text-slate-700">Converted</span>
                  <input
                    aria-label={`Converted leads for ${entry.displayName || 'entry'}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step="1"
                    className={input}
                    value={entry.convertedLeads}
                    disabled={!enabled || !staffEnabled}
                    onChange={(event) => update({ convertedLeads: event.target.value })}
                  />
                </label>
                <label className="block w-44 space-y-1 text-sm">
                  <span className="font-medium text-slate-700">Conversion rate mode</span>
                  <select
                    aria-label={`Conversion rate mode for ${entry.displayName || 'entry'}`}
                    className={input}
                    value={entry.mode}
                    disabled={!enabled || !staffEnabled}
                    onChange={(event) =>
                      update({ mode: event.target.value as DashboardStaffRateMode })
                    }
                  >
                    <option value="AUTO">Automatic</option>
                    <option value="MANUAL">Manual</option>
                  </select>
                </label>
                {entry.mode === 'MANUAL' ? (
                  <label className="block w-36 space-y-1 text-sm">
                    <span className="font-medium text-slate-700">Rate (%)</span>
                    <input
                      aria-label={`Manual conversion rate for ${entry.displayName || 'entry'}`}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={100}
                      step="0.1"
                      className={input}
                      value={entry.manualRate}
                      disabled={!enabled || !staffEnabled}
                      onChange={(event) => update({ manualRate: event.target.value })}
                    />
                  </label>
                ) : (
                  <p className="text-sm text-slate-500">
                    Automatic rate: <span className="font-medium">{autoRate}%</span>
                  </p>
                )}
              </div>
            </div>
          );
        })}
        <button
          type="button"
          className={smallButton}
          disabled={!enabled || !staffEnabled || staffEntries.length >= 100}
          onClick={() => {
            setStaffConfigured(true);
            setStaffEntries((current) => [
              ...current,
              {
                id: newEntryId(),
                userId: '',
                displayName: '',
                totalLeads: '',
                convertedLeads: '',
                mode: 'AUTO',
                manualRate: '',
              },
            ]);
          }}
        >
          Add performer
        </button>
      </SectionShell>

      {/* 6 — Lead Page Counts */}
      <SectionShell
        title="Lead Page Counts"
        description="Count badges on the Leads page (type and stage filter chips). Display-only — clicking a chip always shows the actual matching leads."
        enabled={leadCountEnabled}
        onToggle={setLeadCountEnabled}
        masterEnabled={enabled}
        resetting={reset.isPending}
        onReset={() =>
          sectionReset('leadPageCounts', () => {
            setLeadCountValues(emptyLeadCountForm);
            setLeadCountConfigured(false);
            setLeadCountEnabled(false);
          })
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {LEAD_PAGE_COUNT_KEYS.map((key) => (
            <label key={key} className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700">{LEAD_PAGE_COUNT_LABELS[key]}</span>
              <input
                aria-label={LEAD_PAGE_COUNT_LABELS[key]}
                type="number"
                inputMode="numeric"
                min={0}
                step="1"
                placeholder={
                  actualLeadPageCount(key) !== undefined
                    ? `Actual: ${actualLeadPageCount(key)}`
                    : 'Actual value'
                }
                className={input}
                value={leadCountValues[key]}
                disabled={!enabled || !leadCountEnabled}
                onChange={(event) =>
                  setLeadCountValues((current) => ({ ...current, [key]: event.target.value }))
                }
              />
            </label>
          ))}
        </div>
      </SectionShell>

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
        <Button variant="secondary" onClick={onGlobalReset} isLoading={reset.isPending}>
          Reset to Actual Values
        </Button>
      </div>
    </section>
  );
}

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createTestPrismaClient, truncateAll } from './helpers/test-database.js';
import { createAuthClient, registrationPayload } from './helpers/auth-client.js';
import { getMemoryEmailProvider } from '../src/services/email/email.service.js';
import { hashPassword } from '../src/utils/crypto.js';

let app: Express;
let db: PrismaClient;
beforeAll(async () => {
  db = createTestPrismaClient();
  app = (await import('../src/app.js')).createApp();
});
afterAll(async () => db.$disconnect());
beforeEach(async () => {
  await truncateAll(db);
  getMemoryEmailProvider()?.clear();
});

const ELIGIBLE_EMAIL = 'ytmanager47@gmail.com';

async function registerVerified(email: string, companyName: string, fullName = 'Dharam Pal') {
  const client = createAuthClient(app);
  const res = await client.post(
    '/api/auth/register',
    registrationPayload({ email, companyName, fullName }),
  );
  expect(res.status).toBe(201);
  const verify = await client.post('/api/auth/verify-email', {
    otp: getMemoryEmailProvider()?.lastOtp(email),
  });
  expect(verify.status).toBe(200);
  return client;
}

/** Another ACTIVE user in the same company (proves per-account restriction). */
async function sameCompanyUser(ownerEmail: string, email: string) {
  const ownerUser = await db.user.findUniqueOrThrow({ where: { normalizedEmail: ownerEmail } });
  const role = await db.role.findFirstOrThrow({
    where: { companyId: ownerUser.companyId, name: 'Owner' },
  });
  await db.user.create({
    data: {
      companyId: ownerUser.companyId,
      roleId: role.id,
      username: email.split('@')[0]!,
      fullName: 'Second Owner',
      email,
      normalizedEmail: email,
      passwordHash: await hashPassword('Interscale@2026'),
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
    },
  });
  const client = createAuthClient(app);
  expect(
    (await client.post('/api/auth/login', { email, password: 'Interscale@2026' })).status,
  ).toBe(200);
  return client;
}

const leadPayload = (overrides: Record<string, unknown> = {}) => ({
  customerName: 'Lead Customer',
  phone: '+91 90000 10001',
  leadSource: 'WEBSITE',
  leadType: 'WARM',
  leadStage: 'NEW_LEAD',
  priority: 'MEDIUM',
  rooms: 1,
  adults: 2,
  childrenWithBed: 0,
  childrenWithoutBed: 0,
  infants: 0,
  extraBeds: 0,
  currency: 'INR',
  services: ['HOTEL'],
  itinerary: [{ country: 'India', destination: 'Goa', nights: 3, sequence: 1 }],
  ...overrides,
});

async function seedLead(
  client: ReturnType<typeof createAuthClient>,
  overrides: Record<string, unknown> = {},
) {
  const response = await client.post('/api/queries', leadPayload(overrides));
  expect(response.status).toBe(201);
  return response.body.data as { id: string };
}

const FULL_OVERRIDE = {
  enabled: true,
  totalLeads: 999,
  quotations: 888,
  convertedLeads: 0,
  conversionRate: 12.5,
  agencyRevenue: 123456.78,
  hotLeads: 7,
};

describe('Dashboard KPI overrides (account-restricted)', () => {
  it('allows the eligible account to read, save and see overrides on the dashboard', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');

    const before = await client.get('/api/dashboard/kpi-overrides');
    expect(before.status).toBe(200);
    expect(before.body.data).toMatchObject({
      eligible: true,
      enabled: false,
      values: { totalLeads: null, agencyRevenue: null },
    });

    const saved = await client.put('/api/dashboard/kpi-overrides', FULL_OVERRIDE);
    expect(saved.status).toBe(200);
    expect(saved.body.data.values).toMatchObject({
      totalLeads: 999,
      quotations: 888,
      convertedLeads: 0,
      conversionRate: 12.5,
      agencyRevenue: '123456.78',
      hotLeads: 7,
    });

    const dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.status).toBe(200);
    expect(dash.body.data.kpiOverridesActive).toBe(true);
    expect(dash.body.data.leads).toMatchObject({
      totalLeads: 999,
      convertedLeads: 0,
      conversionRate: 12.5,
      hotLeads: 7,
    });
    expect(dash.body.data.quotations).toMatchObject({
      totalQuotations: 888,
      agencyRevenue: '123456.78',
    });

    // Audit trail recorded both the enablement and the values.
    const logs = await db.activityLog.findMany({
      where: { action: 'DASHBOARD_KPI_OVERRIDES_UPDATED' },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.entityType).toBe('DashboardKpiOverride');
  });

  it('keeps actual values for KPIs without an override (zero is valid)', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    const saved = await client.put('/api/dashboard/kpi-overrides', {
      enabled: true,
      convertedLeads: 0,
    });
    expect(saved.status).toBe(200);

    const dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.kpiOverridesActive).toBe(true);
    // Not overridden: actual (empty period) values remain.
    expect(dash.body.data.leads.totalLeads).toBe(0);
    expect(dash.body.data.leads.conversionRate).toBe(0);
    // Explicit zero override applied.
    expect(dash.body.data.leads.convertedLeads).toBe(0);
  });

  it('rejects every KPI endpoint for other users, including a second Owner', async () => {
    const owner = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    expect((await owner.put('/api/dashboard/kpi-overrides', FULL_OVERRIDE)).status).toBe(200);
    const second = await sameCompanyUser(ELIGIBLE_EMAIL, 'second@vacation.test');

    expect((await second.get('/api/dashboard/kpi-overrides')).status).toBe(403);
    expect((await second.put('/api/dashboard/kpi-overrides', FULL_OVERRIDE)).status).toBe(403);
    expect((await second.post('/api/dashboard/kpi-overrides/reset')).status).toBe(403);

    // The second owner sees actual values, never the eligible account's.
    const dash = await second.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.status).toBe(200);
    expect(dash.body.data.kpiOverridesActive).toBe(false);
    expect(dash.body.data.leads.totalLeads).toBe(0);
  });

  it('isolates overrides across companies', async () => {
    const first = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    expect((await first.put('/api/dashboard/kpi-overrides', FULL_OVERRIDE)).status).toBe(200);

    const other = await registerVerified('someone@other.test', 'Other Travels', 'Other Owner');
    expect((await other.get('/api/dashboard/kpi-overrides')).status).toBe(403);
    const dash = await other.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.kpiOverridesActive).toBe(false);
    expect(dash.body.data.leads.totalLeads).toBe(0);
  });

  it('reset restores actual calculated values immediately', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    expect((await client.put('/api/dashboard/kpi-overrides', FULL_OVERRIDE)).status).toBe(200);

    const reset = await client.post('/api/dashboard/kpi-overrides/reset');
    expect(reset.status).toBe(200);
    expect(reset.body.data).toMatchObject({
      eligible: true,
      enabled: false,
      values: { totalLeads: null, quotations: null, agencyRevenue: null },
    });

    const dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.kpiOverridesActive).toBe(false);
    expect(dash.body.data.leads.totalLeads).toBe(0);

    const logs = await db.activityLog.findMany({
      where: { action: 'DASHBOARD_KPI_OVERRIDES_RESET' },
    });
    expect(logs).toHaveLength(1);
  });

  it('disabling via save restores actual values without clearing them', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    expect((await client.put('/api/dashboard/kpi-overrides', FULL_OVERRIDE)).status).toBe(200);
    const disabled = await client.put('/api/dashboard/kpi-overrides', {
      ...FULL_OVERRIDE,
      enabled: false,
    });
    expect(disabled.status).toBe(200);

    const dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.kpiOverridesActive).toBe(false);
    expect(dash.body.data.leads.totalLeads).toBe(0);

    // Values are retained and re-apply when re-enabled.
    const again = await client.put('/api/dashboard/kpi-overrides', FULL_OVERRIDE);
    expect(again.body.data.values.totalLeads).toBe(999);
  });

  it('validates KPI input types and ranges', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    expect(
      (await client.put('/api/dashboard/kpi-overrides', { enabled: true, totalLeads: -1 })).status,
    ).toBe(400);
    expect(
      (await client.put('/api/dashboard/kpi-overrides', { enabled: true, totalLeads: 1.5 })).status,
    ).toBe(400);
    expect(
      (await client.put('/api/dashboard/kpi-overrides', { enabled: true, conversionRate: 101 }))
        .status,
    ).toBe(400);
    expect(
      (await client.put('/api/dashboard/kpi-overrides', { enabled: true, agencyRevenue: -5 }))
        .status,
    ).toBe(400);
  });

  it('applies partial lead-source overrides, recomputes percentages and chart total', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    await seedLead(client, { leadSource: 'WEBSITE' });
    await seedLead(client, { leadSource: 'REFERRAL' });

    const saved = await client.put('/api/dashboard/kpi-overrides', {
      enabled: true,
      leadSources: { WEBSITE: 3 },
    });
    expect(saved.status).toBe(200);
    // Response carries the full per-source map keyed by stable identifiers.
    expect(saved.body.data.values.leadSources.WEBSITE).toBe(3);
    expect(saved.body.data.values.leadSources.REFERRAL).toBeNull();

    // Persisted across a fresh read (login/refresh equivalent).
    const reread = await client.get('/api/dashboard/kpi-overrides');
    expect(reread.body.data.values.leadSources.WEBSITE).toBe(3);

    const dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.status).toBe(200);
    expect(dash.body.data.kpiOverridesActive).toBe(true);
    const rows = dash.body.data.leadSources as Array<{
      source: string;
      count: number;
      percentage: number;
    }>;
    // Effective counts: WEBSITE overridden 1->3, REFERRAL actual 1. Total 4.
    expect(rows).toEqual([
      expect.objectContaining({ source: 'WEBSITE', count: 3, percentage: 75 }),
      expect.objectContaining({ source: 'REFERRAL', count: 1, percentage: 25 }),
    ]);
    // Centre total (sum of slices) equals the sum of displayed counts.
    expect(rows.reduce((sum, row) => sum + row.count, 0)).toBe(4);
    // The Total Leads KPI card is NOT touched by lead-source overrides.
    expect(dash.body.data.leads.totalLeads).toBe(2);
  });

  it('adds a configured source with no actual leads and accepts zero totals safely', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');

    const saved = await client.put('/api/dashboard/kpi-overrides', {
      enabled: true,
      leadSources: { GOOGLE_ADS: 10, FACEBOOK_ADS: 30 },
    });
    expect(saved.status).toBe(200);

    const dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    const rows = dash.body.data.leadSources as Array<{
      source: string;
      count: number;
      percentage: number;
    }>;
    expect(rows).toEqual([
      expect.objectContaining({ source: 'FACEBOOK_ADS', count: 30, percentage: 75 }),
      expect.objectContaining({ source: 'GOOGLE_ADS', count: 10, percentage: 25 }),
    ]);
    expect(dash.body.data.leads.totalLeads).toBe(0);

    // All-zero effective counts: no NaN, no slices, no crash.
    expect(
      (
        await client.put('/api/dashboard/kpi-overrides', {
          enabled: true,
          leadSources: { GOOGLE_ADS: 0, FACEBOOK_ADS: 0 },
        })
      ).status,
    ).toBe(200);
    const zeroed = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(zeroed.body.data.leadSources).toEqual([]);
  });

  it('lead-source overrides stay per-account and reset restores actuals', async () => {
    const owner = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    await seedLead(owner, { leadSource: 'WEBSITE' });
    expect(
      (
        await owner.put('/api/dashboard/kpi-overrides', {
          enabled: true,
          leadSources: { WEBSITE: 99 },
        })
      ).status,
    ).toBe(200);

    const second = await sameCompanyUser(ELIGIBLE_EMAIL, 'second2@vacation.test');
    expect((await second.get('/api/dashboard/kpi-overrides')).status).toBe(403);
    expect(
      (
        await second.put('/api/dashboard/kpi-overrides', {
          enabled: true,
          leadSources: { WEBSITE: 5 },
        })
      ).status,
    ).toBe(403);
    const secondDash = await second.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(secondDash.body.data.leadSources).toEqual([
      expect.objectContaining({ source: 'WEBSITE', count: 1, percentage: 100 }),
    ]);

    // Reset clears lead sources too; the audit action is reused.
    const reset = await owner.post('/api/dashboard/kpi-overrides/reset');
    expect(reset.body.data.values.leadSources.WEBSITE).toBeNull();
    const dash = await owner.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.leadSources).toEqual([
      expect.objectContaining({ source: 'WEBSITE', count: 1, percentage: 100 }),
    ]);
    expect(await db.activityLog.count({ where: { action: 'DASHBOARD_KPI_OVERRIDES_RESET' } })).toBe(
      1,
    );
  });

  it('validates lead-source counts (non-negative integers, known identifiers)', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    const put = (leadSources: unknown) =>
      client.put('/api/dashboard/kpi-overrides', { enabled: true, leadSources });
    expect((await put({ WEBSITE: -1 })).status).toBe(400);
    expect((await put({ WEBSITE: 1.5 })).status).toBe(400);
    expect((await put({ NOT_A_SOURCE: 3 })).status).toBe(400);
    expect((await put({ Website: 3 })).status).toBe(400);
  });

  const ADVANCED_OVERRIDE = {
    enabled: true,
    confirmedRevenue: {
      enabled: true,
      entries: [
        { id: 'c1', destination: 'Goa', amount: 100.5 },
        { id: 'c2', destination: 'Custom Place', amount: 200 },
      ],
    },
    topDestinations: {
      enabled: true,
      entries: [
        { id: 't1', destination: 'Manali', enquiryCount: 5 },
        { id: 't2', destination: 'Goa', enquiryCount: 9 },
      ],
    },
    staffConversions: {
      enabled: true,
      entries: [
        {
          id: 's1',
          userId: null,
          displayName: 'Custom Person',
          totalLeads: 10,
          convertedLeads: 5,
          conversionRateMode: 'AUTO',
        },
        {
          id: 's2',
          userId: null,
          displayName: 'Manual Person',
          totalLeads: 2,
          convertedLeads: 2,
          conversionRateMode: 'MANUAL',
          conversionRate: 99.9,
        },
        {
          id: 's3',
          userId: null,
          displayName: 'Zero Person',
          totalLeads: 0,
          convertedLeads: 0,
          conversionRateMode: 'AUTO',
        },
      ],
    },
  };

  it('applies confirmed-amount, top-destination and performer datasets with ranking', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    const saved = await client.put('/api/dashboard/kpi-overrides', ADVANCED_OVERRIDE);
    expect(saved.status).toBe(200);
    expect(saved.body.data.sections.confirmedRevenue).toMatchObject({
      configured: true,
      enabled: true,
    });
    expect(saved.body.data.sections.staffConversions.entries).toHaveLength(3);

    const dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.kpiOverridesActive).toBe(true);
    // Ranked by amount descending; amounts formatted as 2dp money strings.
    expect(dash.body.data.confirmedRevenueByDestination).toEqual([
      { destination: 'Custom Place', totalAmount: '200.00' },
      { destination: 'Goa', totalAmount: '100.50' },
    ]);
    // Ranked by enquiry count descending.
    expect(dash.body.data.topDestinations).toEqual([
      { destination: 'Goa', enquiryCount: 9 },
      { destination: 'Manali', enquiryCount: 5 },
    ]);
    // Ranked by effective rate: MANUAL 99.9 > AUTO 5/10=50 > AUTO 0/0=0.
    expect(dash.body.data.staffConversions).toEqual([
      expect.objectContaining({
        userId: 's2',
        displayName: 'Manual Person',
        conversionRate: 99.9,
        rank: 1,
      }),
      expect.objectContaining({
        userId: 's1',
        displayName: 'Custom Person',
        conversionRate: 50,
        rank: 2,
      }),
      expect.objectContaining({
        userId: 's3',
        displayName: 'Zero Person',
        conversionRate: 0,
        rank: 3,
      }),
    ]);

    // Nothing was written to business tables.
    expect(await db.booking.count()).toBe(0);
    expect(await db.destination.count()).toBe(0);
    expect(await db.query.count()).toBe(0);
  });

  it('honours independent section toggles (kpiCards off, datasets off)', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    const saved = await client.put('/api/dashboard/kpi-overrides', {
      ...ADVANCED_OVERRIDE,
      ...FULL_OVERRIDE,
      kpiCardsEnabled: false,
      topDestinations: { enabled: false, entries: ADVANCED_OVERRIDE.topDestinations.entries },
    });
    expect(saved.status).toBe(200);

    const dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    // KPI cards section disabled: actual values, despite configured scalars.
    expect(dash.body.data.leads.totalLeads).toBe(0);
    // Top destinations dataset disabled: actual (empty) statistics.
    expect(dash.body.data.topDestinations).toEqual([]);
    // Other sections still apply.
    expect(dash.body.data.confirmedRevenueByDestination).toHaveLength(2);
    expect(dash.body.data.kpiOverridesActive).toBe(true);
  });

  it('supports custom lead-source entries and intentional empty datasets', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    await seedLead(client, { leadSource: 'WEBSITE' });

    const saved = await client.put('/api/dashboard/kpi-overrides', {
      enabled: true,
      leadSources: {
        enabled: true,
        entries: [
          { id: 'source:WEBSITE', source: 'WEBSITE', label: null, count: 10 },
          { id: 'custom-1', source: null, label: 'Partner Referral X', count: 30 },
        ],
      },
    });
    expect(saved.status).toBe(200);
    // Legacy map view still reflects the source entry.
    expect(saved.body.data.values.leadSources.WEBSITE).toBe(10);
    expect(saved.body.data.sections.leadSources.entries).toEqual([
      expect.objectContaining({
        id: 'custom-1',
        source: null,
        label: 'Partner Referral X',
        count: 30,
      }),
    ]);

    let dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.leadSources).toEqual([
      expect.objectContaining({ label: 'Partner Referral X', count: 30, percentage: 75 }),
      expect.objectContaining({ source: 'WEBSITE', count: 10, percentage: 25 }),
    ]);

    // Removing the custom entry (dataset without it) drops it from the chart.
    expect(
      (
        await client.put('/api/dashboard/kpi-overrides', {
          enabled: true,
          leadSources: {
            enabled: true,
            entries: [{ id: 'source:WEBSITE', source: 'WEBSITE', label: null, count: 10 }],
          },
        })
      ).status,
    ).toBe(200);
    dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.leadSources).toEqual([
      expect.objectContaining({ source: 'WEBSITE', count: 10, percentage: 100 }),
    ]);

    // Intentionally empty dataset: configured, enabled, zero entries.
    expect(
      (
        await client.put('/api/dashboard/kpi-overrides', {
          enabled: true,
          leadSources: { enabled: true, entries: [] },
        })
      ).status,
    ).toBe(200);
    const got = await client.get('/api/dashboard/kpi-overrides');
    expect(got.body.data.sections.leadSources).toMatchObject({ configured: true, entries: [] });
    dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.leadSources).toEqual([]);
  });

  it('section reset clears only that section; global reset clears all', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    expect((await client.put('/api/dashboard/kpi-overrides', ADVANCED_OVERRIDE)).status).toBe(200);

    const resetOne = await client.post('/api/dashboard/kpi-overrides/reset', {
      section: 'confirmedRevenue',
    });
    expect(resetOne.status).toBe(200);
    expect(resetOne.body.data.sections.confirmedRevenue.configured).toBe(false);
    expect(resetOne.body.data.sections.staffConversions.configured).toBe(true);

    let dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.confirmedRevenueByDestination).toEqual([]);
    expect(dash.body.data.staffConversions).toHaveLength(3);

    const resetAll = await client.post('/api/dashboard/kpi-overrides/reset');
    expect(resetAll.status).toBe(200);
    expect(resetAll.body.data.sections.staffConversions.configured).toBe(false);
    dash = await client.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.staffConversions).toEqual([]);
    expect(dash.body.data.kpiOverridesActive).toBe(false);

    const resetLogs = await db.activityLog.findMany({
      where: { action: 'DASHBOARD_KPI_OVERRIDES_RESET' },
    });
    expect(resetLogs).toHaveLength(2);
  });

  it('validates advanced datasets (duplicates, modes, ranges)', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    const put = (body: Record<string, unknown>) => client.put('/api/dashboard/kpi-overrides', body);

    // Duplicate destinations (case-insensitive).
    expect(
      (
        await put({
          enabled: true,
          topDestinations: {
            enabled: true,
            entries: [
              { id: 'a', destination: 'Goa', enquiryCount: 1 },
              { id: 'b', destination: 'goa', enquiryCount: 2 },
            ],
          },
        })
      ).status,
    ).toBe(400);
    // AUTO converted > total.
    expect(
      (
        await put({
          enabled: true,
          staffConversions: {
            enabled: true,
            entries: [
              {
                id: 'a',
                userId: null,
                displayName: 'Asha',
                totalLeads: 2,
                convertedLeads: 5,
                conversionRateMode: 'AUTO',
              },
            ],
          },
        })
      ).status,
    ).toBe(400);
    // MANUAL without a rate.
    expect(
      (
        await put({
          enabled: true,
          staffConversions: {
            enabled: true,
            entries: [
              {
                id: 'a',
                userId: null,
                displayName: 'Asha',
                totalLeads: 2,
                convertedLeads: 1,
                conversionRateMode: 'MANUAL',
                conversionRate: null,
              },
            ],
          },
        })
      ).status,
    ).toBe(400);
    // Duplicate custom lead-source labels.
    expect(
      (
        await put({
          enabled: true,
          leadSources: {
            enabled: true,
            entries: [
              { id: 'a', source: null, label: 'Partner X', count: 1 },
              { id: 'b', source: null, label: 'partner x', count: 2 },
            ],
          },
        })
      ).status,
    ).toBe(400);
    // Negative money.
    expect(
      (
        await put({
          enabled: true,
          confirmedRevenue: {
            enabled: true,
            entries: [{ id: 'a', destination: 'Goa', amount: -1 }],
          },
        })
      ).status,
    ).toBe(400);
    // Unknown reset section.
    expect(
      (await client.post('/api/dashboard/kpi-overrides/reset', { section: 'nope' })).status,
    ).toBe(400);
  });

  it('advanced sections reject unauthorised accounts and stay per-account', async () => {
    const owner = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    expect((await owner.put('/api/dashboard/kpi-overrides', ADVANCED_OVERRIDE)).status).toBe(200);

    const second = await sameCompanyUser(ELIGIBLE_EMAIL, 'second3@vacation.test');
    expect((await second.put('/api/dashboard/kpi-overrides', ADVANCED_OVERRIDE)).status).toBe(403);
    expect(
      (await second.post('/api/dashboard/kpi-overrides/reset', { section: 'leadSources' })).status,
    ).toBe(403);
    const dash = await second.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.staffConversions).toEqual([]);
    expect(dash.body.data.kpiOverridesActive).toBe(false);
  });

  it('never lets client-supplied identity fields widen access', async () => {
    const client = await registerVerified('intruder@other.test', 'Other Travels', 'Intruder');
    const res = await client.put('/api/dashboard/kpi-overrides', {
      ...FULL_OVERRIDE,
      email: ELIGIBLE_EMAIL,
    });
    expect(res.status).toBe(403);
    expect(await db.dashboardKpiOverride.count()).toBe(0);
  });

  it('applies lead page count overrides to chip counts only, list stays actual', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    await seedLead(client, { leadType: 'HOT' });
    await seedLead(client, { leadType: 'WARM' });

    const saved = await client.put('/api/dashboard/kpi-overrides', {
      enabled: true,
      leadPageCounts: {
        enabled: true,
        counts: { all: 999, hot: 0, newLead: 5, bookingConfirmed: null },
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.data.sections.leadPageCounts).toMatchObject({
      configured: true,
      enabled: true,
      counts: { all: 999, hot: 0, newLead: 5 },
    });

    const analytics = await client.get('/api/queries/analytics');
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.totalLeads).toBe(999);
    expect(analytics.body.data.byLeadType).toMatchObject({ HOT: 0, WARM: 1 });
    expect(analytics.body.data.byLeadStage).toMatchObject({ NEW_LEAD: 5 });
    expect(analytics.body.data.leadPageCountsCustomActive).toBe(true);
    // Actuals are echoed for settings placeholders.
    expect(analytics.body.data.leadPageCountsActual).toMatchObject({ all: 2, hot: 1, newLead: 2 });

    // Filtering still returns the actual matching records.
    const filtered = await client.get('/api/queries?leadStage=NEW_LEAD&pageSize=100');
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.pagination.total).toBe(2);
    expect(await db.query.count()).toBe(2);
  });

  it('lead page counts: blank preserves actual, section reset restores, others isolated', async () => {
    const owner = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    await seedLead(owner, { leadType: 'HOT' });

    expect(
      (
        await owner.put('/api/dashboard/kpi-overrides', {
          enabled: true,
          totalLeads: 4242,
          leadPageCounts: { enabled: true, counts: { hot: 77, all: null } },
        })
      ).status,
    ).toBe(200);

    let analytics = await owner.get('/api/queries/analytics');
    expect(analytics.body.data.totalLeads).toBe(1); // null count = actual
    expect(analytics.body.data.byLeadType.HOT).toBe(77);

    const second = await sameCompanyUser(ELIGIBLE_EMAIL, 'second4@vacation.test');
    expect(
      (
        await second.put('/api/dashboard/kpi-overrides', {
          enabled: true,
          leadPageCounts: { enabled: true, counts: { all: 1 } },
        })
      ).status,
    ).toBe(403);
    const secondAnalytics = await second.get('/api/queries/analytics');
    expect(secondAnalytics.body.data.totalLeads).toBe(1);
    expect(secondAnalytics.body.data.leadPageCountsCustomActive).toBe(false);

    // Section reset clears only lead page counts; KPI card override remains.
    const reset = await owner.post('/api/dashboard/kpi-overrides/reset', {
      section: 'leadPageCounts',
    });
    expect(reset.body.data.sections.leadPageCounts.configured).toBe(false);
    analytics = await owner.get('/api/queries/analytics');
    expect(analytics.body.data.byLeadType.HOT).toBe(1);
    expect(analytics.body.data.leadPageCountsCustomActive).toBe(false);
    const dash = await owner.get('/api/dashboard/analytics?period=THIS_YEAR');
    expect(dash.body.data.leads.totalLeads).toBe(4242);
  });

  it('validates lead page count values', async () => {
    const client = await registerVerified(ELIGIBLE_EMAIL, 'Vacation Triangle');
    const put = (counts: unknown) =>
      client.put('/api/dashboard/kpi-overrides', {
        enabled: true,
        leadPageCounts: { enabled: true, counts },
      });
    expect((await put({ all: -1 })).status).toBe(400);
    expect((await put({ hot: 1.5 })).status).toBe(400);
    expect((await put({ bogus: 3 })).status).toBe(400);
  });
});

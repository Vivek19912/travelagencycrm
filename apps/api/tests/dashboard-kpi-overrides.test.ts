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

  it('never lets client-supplied identity fields widen access', async () => {
    const client = await registerVerified('intruder@other.test', 'Other Travels', 'Intruder');
    const res = await client.put('/api/dashboard/kpi-overrides', {
      ...FULL_OVERRIDE,
      email: ELIGIBLE_EMAIL,
    });
    expect(res.status).toBe(403);
    expect(await db.dashboardKpiOverride.count()).toBe(0);
  });
});

import { Router } from 'express';
import {
  PERMISSIONS,
  dashboardKpiOverrideInputSchema,
  dashboardKpiOverrideResetSchema,
  dashboardQuerySchema,
  upcomingTravelQuerySchema,
} from '@interscale/shared';
import { requireAuth, requireVerifiedEmail } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { validateRequest } from '../../middleware/validate-request.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { dashboardController as c } from './dashboard.controller.js';
import { kpiOverridesController as k } from './kpi-overrides.controller.js';

const router = Router();
router.use(requireAuth, requireVerifiedEmail);

router.get(
  '/analytics',
  requirePermission(PERMISSIONS.DASHBOARD_VIEW),
  validateRequest({ query: dashboardQuerySchema }),
  asyncHandler(c.analytics),
);
router.get(
  '/operations',
  requirePermission(PERMISSIONS.DASHBOARD_VIEW),
  validateRequest({ query: dashboardQuerySchema }),
  asyncHandler(c.operations),
);
router.get(
  '/upcoming-travel',
  requirePermission(PERMISSIONS.DASHBOARD_VIEW),
  validateRequest({ query: upcomingTravelQuerySchema }),
  asyncHandler(c.upcomingTravel),
);

// Account-restricted KPI overrides. Eligibility (allowlisted account email
// resolved server-side from the session user) is enforced in the service —
// these routes intentionally carry no role permission, because no role, not
// even Owner, grants eligibility on its own.
router.get('/kpi-overrides', asyncHandler(k.get));
router.put(
  '/kpi-overrides',
  validateRequest({ body: dashboardKpiOverrideInputSchema }),
  asyncHandler(k.save),
);
router.post(
  '/kpi-overrides/reset',
  validateRequest({ body: dashboardKpiOverrideResetSchema }),
  asyncHandler(k.reset),
);

export { router as dashboardRoutes };

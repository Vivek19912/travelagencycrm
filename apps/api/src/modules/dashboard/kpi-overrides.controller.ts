import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/api-response.js';
import { UnauthorizedError } from '../../utils/errors.js';
import { kpiOverridesService } from './kpi-overrides.service.js';

const auth = (req: Request) => {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
};

const context = (req: Request) => ({
  ipAddress: req.ip ?? null,
  userAgent: req.get('user-agent') ?? null,
});

export const kpiOverridesController = {
  get: async (req: Request, res: Response) =>
    sendSuccess(res, await kpiOverridesService.get(auth(req)), 'Dashboard KPI settings loaded.'),
  save: async (req: Request, res: Response) =>
    sendSuccess(
      res,
      await kpiOverridesService.save(auth(req), req.body, context(req)),
      'Dashboard KPI settings saved.',
    ),
  reset: async (req: Request, res: Response) =>
    sendSuccess(
      res,
      await kpiOverridesService.reset(auth(req), context(req), req.body?.section),
      'Dashboard KPI overrides reset to actual values.',
    ),
};

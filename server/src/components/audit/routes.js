// REST interface of the Audit & Reporting component.
import { Router } from 'express';
import { h } from '../../util.js';
import { requireRole } from '../../auth.js';
import { recentAudit, getRetentionPolicy } from './service.js';
import * as rep from './reporting.js';

export function routes(db) {
  const r = Router();
  r.get('/evidence/inspections/:id', h((req, res) => res.json(rep.inspectionEvidence(db, req.user, req.params.id))));
  r.get('/evidence/inspections/:id/export', h((req, res) => {
    const out = rep.exportEvidence(db, req.user, req.params.id);
    res.setHeader('Content-Disposition', `attachment; filename="evidence-${req.params.id}.json"`);
    res.json(out);
  }));
  r.get('/dashboard', requireRole('director'), h((req, res) => {
    if (req.query.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="nexus-dashboard.csv"');
      return res.send(rep.dashboardCsv(db, req.query));
    }
    res.json(rep.dashboard(db, req.query));
  }));
  r.get('/audit', requireRole('security_staff'), h((req, res) => res.json(recentAudit(db, Number(req.query.limit) || 200))));
  r.get('/retention-policies/:type', h((req, res) => res.json(getRetentionPolicy(db, req.params.type))));
  return r;
}

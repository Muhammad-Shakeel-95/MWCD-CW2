// REST interface of the Knowledge & Procedures component.
import { Router } from 'express';
import { h } from '../../util.js';
import { requireRole } from '../../auth.js';
import * as svc from './service.js';

export function routes(db) {
  const r = Router();
  r.get('/resources', h((req, res) => res.json(svc.discoverResource(db, req.user, req.query.q || ''))));
  r.get('/experts', h((req, res) => res.json(req.user.user_type === 'client' ? [] : svc.discoverExperts(db, req.user, req.query.q || ''))));
  r.get('/resources/:id', h((req, res) => res.json(svc.getProcedure(db, req.user, req.params.id))));
  r.get('/versions/:id', h((req, res) => res.json(svc.getVersionChecked(db, req.user, req.params.id))));

  r.post('/procedures/:id/versions', requireRole('author', 'regional_lead'), h((req, res) =>
    res.status(201).json(svc.submitRevision(db, req.user, req.params.id, req.body))));

  r.get('/reviews', requireRole('reviewer'), h((req, res) => res.json(svc.reviewQueue(db, req.user))));
  r.get('/versions/:id/independence', requireRole('reviewer'), h((req, res) =>
    res.json(svc.checkReviewerIndependence(db, req.user.user_id, req.params.id))));
  r.post('/versions/:id/reviews', requireRole('reviewer'), h((req, res) => res.json(svc.reviewVersion(db, req.user, req.params.id, req.body))));

  r.post('/versions/:id/publish', requireRole('knowledge_steward'), h((req, res) => res.json(svc.publishVersion(db, req.user, req.params.id, req.body))));
  r.get('/publishing-queue', requireRole('knowledge_steward'), h((req, res) =>
    res.json(db.all(`SELECT v.version_id, v.procedure_id, v.version_no, v.title, v.approval_date, v.is_correction,
                       (SELECT count(*) FROM sections s WHERE s.version_id = v.version_id AND s.is_withdrawn = 1) AS withdrawn_sections,
                       (SELECT count(*) FROM inspections i JOIN procedure_versions p ON p.version_id = i.version_id
                          WHERE p.procedure_id = v.procedure_id AND i.version_id <> v.version_id AND i.status = 'in_progress') AS affected_inspections
                     FROM procedure_versions v WHERE v.status = 'approved' ORDER BY v.approval_date`))));


  r.post('/variants', requireRole('author', 'regional_lead'), h((req, res) => res.status(201).json(svc.adaptProcedure(db, req.user, req.body))));
  r.get('/variants/pending', requireRole('regional_lead'), h((req, res) => res.json(svc.pendingVariants(db, req.user))));
  r.get('/variants/applicable', h((req, res) => {
    const procedureId = req.query.procedure_id || 'PROC-PRV';
    svc.requireProcedureVisible(db, req.user, procedureId);
    res.json(svc.applicableVariants(db, String(req.query.installation_id || ''), procedureId));
  }));
  r.get('/variants/:id', h((req, res) => {
    const v = svc.getVariant(db, req.params.id);
    svc.requireProcedureVisible(db, req.user, v.procedure_id, 'Variant');
    res.json(v);
  }));
  r.post('/variants/:id/decision', requireRole('regional_lead'), h((req, res) =>
    res.json(svc.approveVariant(db, req.user, req.params.id, req.body.approve !== false))));

  r.post('/withdrawals', h((req, res) => res.status(201).json(svc.requestWithdrawal(db, req.user, req.body))));
  r.get('/withdrawals', requireRole('knowledge_steward'), h((req, res) => res.json(svc.listWithdrawals(db))));
  r.get('/withdrawals/:id/scope', requireRole('knowledge_steward'), h((req, res) => res.json(svc.withdrawalScope(db, req.params.id))));
  r.post('/withdrawals/:id/process', requireRole('knowledge_steward'), h((req, res) => res.json(svc.processWithdrawal(db, req.user, req.params.id, req.body))));
  return r;
}

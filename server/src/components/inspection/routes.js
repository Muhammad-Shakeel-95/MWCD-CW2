// REST interface of the Field Inspection component.
import { Router } from 'express';
import { h } from '../../util.js';
import { requireRole } from '../../auth.js';
import * as svc from './service.js';
import { requireProcedureVisible } from '../knowledge/service.js';

export function routes(db) {
  const r = Router();
  r.get('/inspections', h((req, res) => res.json(svc.listInspections(db, req.user))));
  r.post('/inspections', requireRole('engineer'), h((req, res) => res.status(201).json(svc.startInspection(db, req.user, req.body))));
  r.get('/guidance-options', h((req, res) => {
    const procedureId = req.query.procedure_id || 'PROC-PRV';
    requireProcedureVisible(db, req.user, procedureId);
    res.json(svc.guidanceOptions(db, String(req.query.installation_id || ''), procedureId));
  }));
  r.get('/inspections/:id', h((req, res) => res.json(svc.getInspection(db, req.user, req.params.id))));
  r.post('/inspections/:id/complete', requireRole('engineer', 'project_manager'), h((req, res) =>
    res.json(svc.completeInspection(db, req.user, req.params.id))));

  r.post('/guidance/download', requireRole('engineer'), h((req, res) => res.status(201).json(svc.downloadGuidance(db, req.user, req.body))));
  r.get('/guidance/:id/updates', h((req, res) => res.json(svc.checkForUpdates(db, req.user, req.params.id))));

  r.post('/submissions', requireRole('engineer'), h((req, res) => {
    const out = svc.submitRecord(db, req.user, req.body);
    res.status(out.duplicate ? 200 : 201).json(out);
  }));
  r.get('/submissions/:id', h((req, res) => res.json(svc.submissionStatus(db, req.user, req.params.id))));

  r.get('/records/:id', h((req, res) => res.json(svc.getRecordChecked(db, req.user, req.params.id))));
  r.patch('/records/:id', requireRole('engineer'), h((req, res) => res.json(svc.amendRecord(db, req.user, req.params.id, req.body))));
  r.post('/records/:id/sign', requireRole('client'), h((req, res) => res.json(svc.signRecord(db, req.user, req.params.id, req.body))));
  r.post('/records/consolidate', requireRole('project_manager'), h((req, res) => res.status(201).json(svc.consolidate(db, req.user, req.body))));

  r.get('/client/records-to-sign', requireRole('client'), h((req, res) => res.json(svc.unsignedForClient(db, req.user))));
  return r;
}

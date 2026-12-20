// REST interface of the Specialist Assignment component.
import { Router } from 'express';
import { h } from '../../util.js';
import { requireRole } from '../../auth.js';
import * as svc from './service.js';

export function routes(db) {
  const r = Router();
  r.get('/specialist-requests', h((req, res) => res.json(svc.listRequests(db, req.user))));
  r.post('/specialist-requests', requireRole('project_manager'), h((req, res) => res.status(201).json(svc.createRequest(db, req.user, req.body))));
  r.get('/specialist-requests/:id/candidates', requireRole('project_manager'), h((req, res) => res.json(svc.candidates(db, req.user, req.params.id))));
  r.post('/specialist-requests/:id/assignments', requireRole('project_manager'), h((req, res) =>
    res.status(201).json(svc.proposeAssignment(db, req.user, req.params.id, req.body.specialist_id))));

  r.get('/assignments/:id', h((req, res) => res.json(svc.getAssignmentChecked(db, req.user, req.params.id))));
  r.post('/assignments/:id/client-decision', requireRole('client'), h((req, res) => res.json(svc.clientDecision(db, req.user, req.params.id, req.body))));
  r.post('/assignments/:id/replace', requireRole('project_manager'), h((req, res) => res.json(svc.replaceSpecialist(db, req.user, req.params.id, req.body))));
  r.post('/assignments/:id/suspend', requireRole('project_manager'), h((req, res) => res.json(svc.suspendAssignment(db, req.user, req.params.id, req.body))));
  r.post('/assignments/:id/reinstate', requireRole('project_manager'), h((req, res) => res.json(svc.reinstateAssignment(db, req.user, req.params.id))));
  r.post('/assignments/:id/extend', requireRole('project_manager'), h((req, res) => res.json(svc.extendExistingBooking(db, req.user, req.params.id, req.body))));

  r.get('/me/assignments', h((req, res) =>
    res.json(db.all('SELECT assignment_id FROM assignments WHERE specialist_id = ? ORDER BY created_at DESC', req.user.user_id)
      .map((a) => svc.getAssignment(db, a.assignment_id)))));
  return r;
}

// REST interface of the Projects component.
import { Router } from 'express';
import { h } from '../../util.js';
import { requireRole } from '../../auth.js';
import * as svc from './service.js';

export function routes(db) {
  const r = Router();
  r.get('/projects/:id', h((req, res) => res.json(svc.getProject(db, req.user, req.params.id))));
  r.get('/projects/:id/decisions', h((req, res) => { svc.getProject(db, req.user, req.params.id); res.json(svc.listDecisions(db, req.params.id)); }));
  r.post('/projects/:id/decisions', h((req, res) => res.status(201).json(svc.recordDecision(db, req.user, req.params.id, req.body))));
  r.post('/decisions/:id/authorise', requireRole('supervisor'), h((req, res) => res.json(svc.authoriseTemporaryException(db, req.user, req.params.id, req.body))));
  r.put('/projects/:id/members/:userId', requireRole('project_manager'), h((req, res) =>
    res.json(svc.setMember(db, req.user, req.params.id, req.params.userId, req.body.active !== false))));
  r.post('/projects/:id/archive', requireRole('project_manager'), h((req, res) => res.json(svc.archiveProject(db, req.user, req.params.id))));
  return r;
}

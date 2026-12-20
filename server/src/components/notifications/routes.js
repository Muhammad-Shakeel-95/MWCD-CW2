// REST interface of the Notifications component.
import { Router } from 'express';
import { h } from '../../util.js';
import * as svc from './service.js';

export function routes(db) {
  const r = Router();
  r.get('/notifications', h((req, res) => res.json(svc.listMine(db, req.user, { unreadOnly: req.query.unread === '1' }))));
  r.get('/notifications/counts', h((req, res) => res.json(svc.counts(db, req.user))));
  r.post('/notifications/read-all', h((req, res) => res.json(svc.markAllRead(db, req.user))));
  r.post('/notifications/:id/read', h((req, res) => res.json(svc.markRead(db, req.user, req.params.id))));
  r.post('/notifications/:id/done', h((req, res) => res.json(svc.completeTask(db, req.user, req.params.id))));
  return r;
}

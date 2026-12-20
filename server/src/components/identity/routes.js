// REST interface of the Identity & Access component.
import { Router } from 'express';
import { h, forbidden } from '../../util.js';
import { issueToken, requireRole } from '../../auth.js';
import * as svc from './service.js';

/** Public routes (no token). */
export function publicRoutes(db) {
  const r = Router();
  r.post('/auth/login', h((req, res) => {
    const user = svc.login(db, req.body.email, req.body.password);
    res.json({ token: issueToken(user), user: { ...user, authority: svc.currentAuthority(db, user) } });
  }));
  // Demo helper for the login screen: lists the demo accounts (no secrets).
  r.get('/auth/demo-users', h((req, res) => {
    const users = db.all('SELECT user_id FROM users ORDER BY user_type, name').map((u) => svc.getUser(db, u.user_id));
    res.json(users.map(({ user_id, name, email, user_type, roles, office_name, partner_name, client_name }) =>
      ({ user_id, name, email, user_type, roles, organisation: office_name || partner_name || client_name })));
  }));
  return r;
}

export function routes(db) {
  const r = Router();
  r.get('/me', h((req, res) => res.json({ ...req.user, authority: svc.currentAuthority(db, req.user) })));
  r.get('/me/projects', h((req, res) => {
    const ids = svc.visibleProjectIds(db, req.user);
    const rows = ids.map((pid) => {
      const p = db.get(`SELECT p.*, c.organisation_name AS client_name, o.name AS office_name, u.name AS manager_name
                        FROM projects p JOIN clients c ON c.client_id = p.client_id JOIN offices o ON o.office_id = p.office_id
                        JOIN users u ON u.user_id = p.manager_id WHERE p.project_id = ?`, pid);
      return { ...p, authority: svc.projectAuthority(db, req.user, pid) };
    });
    res.json(rows);
  }));
  r.get('/projects/:id/authority', h((req, res) => res.json(svc.projectAuthority(db, req.user, req.params.id))));

  r.get('/personnel', h((req, res) => res.json(svc.personnelDirectory(db))));

  r.post('/emergency-access', requireRole('supervisor'), h((req, res) => res.status(201).json(svc.grantEmergencyAccess(db, req.user, req.body))));
  r.get('/emergency-access', requireRole('supervisor', 'security_staff'), h((req, res) => res.json(svc.listEmergencyAccess(db))));
  r.post('/emergency-access/:id/review', requireRole('security_staff'), h((req, res) =>
    res.json(svc.reviewEmergencyAccess(db, req.user, req.params.id, req.body.note))));
  r.post('/emergency-access/:id/revoke', requireRole('supervisor', 'security_staff'), h((req, res) => res.json(svc.revokeEmergencyAccess(db, req.user, req.params.id))));

  r.get('/users/:id/identifiers', requireRole('security_staff'), h((req, res) => res.json(svc.identifiersFor(db, req.params.id))));
  r.post('/identifiers/link', requireRole('security_staff'), h((req, res) => res.json(svc.linkIdentifier(db, req.user, req.body))));
  r.get('/users', requireRole('security_staff', 'supervisor'), h((req, res) =>
    res.json(db.all(`SELECT u.user_id, u.name, u.user_type, u.employment_status, u.account_status, u.is_contractor,
                            COALESCE(o.name, p.name, c.organisation_name) AS organisation,
                            (SELECT group_concat(role, ', ') FROM user_roles r WHERE r.user_id = u.user_id) AS roles,
                            (SELECT count(*) FROM staff_identifiers s WHERE s.user_id = u.user_id) AS identifier_count
                     FROM users u LEFT JOIN offices o ON o.office_id = u.office_id
                     LEFT JOIN partner_organisations p ON p.partner_org_id = u.partner_org_id
                     LEFT JOIN clients c ON c.client_id = u.client_id ORDER BY u.name`))));

  r.get('/clients/:clientId/authorised-personnel', h((req, res) => {
    if (req.user.user_type === 'client' && req.user.client_id !== req.params.clientId)
      throw forbidden('OWN_CLIENT_ONLY', "You can only see your own organisation's list");
    res.json(svc.authorisedList(db, req.params.clientId));
  }));
  return r;
}

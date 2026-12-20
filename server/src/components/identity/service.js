// Identity & Access component: Log In, Grant Emergency Access.
import bcrypt from 'bcryptjs';
import { badRequest, conflict, forbidden, notFound, newId, nowIso } from '../../util.js';
import { logAudit } from '../audit/service.js';
import { notify, usersWithRole, closeTasks } from '../notifications/service.js';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const FIELD_ROLES = ['engineer', 'specialist'];

export function getUser(db, userId) {
  const u = db.get(`SELECT u.user_id, u.name, u.email, u.user_type, u.account_status, u.employment_status, u.is_contractor,
                           u.office_id, u.partner_org_id, u.client_id, u.discipline, u.expertise,
                           o.name AS office_name, p.name AS partner_name, p.approval_status AS partner_status,
                           c.organisation_name AS client_name
                    FROM users u
                    LEFT JOIN offices o ON o.office_id = u.office_id
                    LEFT JOIN partner_organisations p ON p.partner_org_id = u.partner_org_id
                    LEFT JOIN clients c ON c.client_id = u.client_id
                    WHERE u.user_id = ?`, userId);
  if (!u) return null;
  u.roles = db.all('SELECT role FROM user_roles WHERE user_id = ? ORDER BY role', userId).map((r) => r.role);
  return u;
}

/**
 * Verify Current Authority: every source must agree; the most restrictive result wins.
 * Returns { allowed, reasons[] }.
 */
export function currentAuthority(db, user) {
  const reasons = [];
  if (user.account_status !== 'active') reasons.push(`Nexus account is ${user.account_status}`);
  if (user.user_type === 'employee' && user.employment_status !== 'employed')
    reasons.push(`Human Resources System shows employment status "${user.employment_status}"`);
  if (user.user_type === 'partner' && user.partner_status !== 'approved')
    reasons.push(`Partner organisation is ${user.partner_status}`);
  return { allowed: reasons.length === 0, reasons };
}

/** Project-level authority: project membership + client's authorised list, or a live emergency grant. */
export function projectAuthority(db, user, projectId) {
  const project = db.get('SELECT * FROM projects WHERE project_id = ?', projectId);
  if (!project) return { allowed: false, reasons: ['Project not found'] };
  const base = currentAuthority(db, user);
  if (!base.allowed) return base;
  if (user.user_type === 'client') {
    return project.client_id === user.client_id
      ? { allowed: true, reasons: [] }
      : { allowed: false, reasons: ["Project belongs to another client"] };
  }
  const reasons = [];
  const m = db.get('SELECT active FROM project_members WHERE project_id = ? AND user_id = ?', projectId, user.user_id);
  if (!m || !m.active) reasons.push('Project System does not list you as a current member');
  // Field staff work on the client's site and documents, so they must also be on the client's list.
  const onList = db.get('SELECT 1 AS ok FROM authorised_personnel WHERE client_id = ? AND user_id = ?', project.client_id, user.user_id);
  const isFieldStaff = user.roles.some((r) => FIELD_ROLES.includes(r));
  if (!onList && isFieldStaff) reasons.push("Not on the client's list of authorised personnel");
  if (reasons.length === 0) return { allowed: true, reasons: [] };
  const grant = activeEmergencyGrant(db, user.user_id, projectId);
  if (grant) return { allowed: true, emergency: true, grant_id: grant.grant_id, reasons };
  return { allowed: false, reasons };
}

export function requireProjectAuthority(db, user, projectId) {
  const a = projectAuthority(db, user, projectId);
  if (!a.allowed) throw forbidden('NO_PROJECT_AUTHORITY', 'You are not currently authorised for this project', a.reasons);
  return a;
}

/**
 * Projects the user may currently work on (one professional identity, each project kept separate).
 * Only Security Staff (who investigate access and evidence) see every project; Directors and Knowledge Stewards
 * see only the projects they are members of, so restricted projects and their clients are never exposed.
 */
export const canInvestigate = (user) => user.roles.includes('security_staff');

export function visibleProjectIds(db, user) {
  if (user.user_type === 'client')
    return db.all('SELECT project_id FROM projects WHERE client_id = ?', user.client_id).map((r) => r.project_id);
  if (canInvestigate(user))
    return db.all('SELECT project_id FROM projects').map((r) => r.project_id);
  return db.all('SELECT project_id FROM projects').map((r) => r.project_id)
    .filter((pid) => projectAuthority(db, user, pid).allowed);
}

export function activeEmergencyGrant(db, userId, projectId) {
  return db.get(`SELECT * FROM emergency_access WHERE granted_to = ? AND project_id = ?
                 AND start_time <= ? AND expiry_time > ? ORDER BY expiry_time DESC`, userId, projectId, nowIso(), nowIso());
}

export function login(db, email, password) {
  const row = db.get('SELECT user_id, name, password_hash, account_status, failed_logins, locked_until FROM users WHERE email = ?', String(email || '').toLowerCase());
  if (!row) throw forbidden('INVALID_CREDENTIALS', 'Email or password is incorrect');
  // the lock is temporary; it lifts by itself after LOCK_MINUTES.
  if (row.account_status === 'locked') {
    if (row.locked_until && row.locked_until <= nowIso()) {
      db.run("UPDATE users SET account_status = 'active', failed_logins = 0, locked_until = NULL WHERE user_id = ?", row.user_id);
    } else {
      throw forbidden('ACCOUNT_LOCKED', `Account locked after repeated failed attempts${row.locked_until ? ` until ${row.locked_until.slice(11, 16)} UTC` : ''}`);
    }
  }
  if (!bcrypt.compareSync(String(password || ''), row.password_hash)) {
    const failed = (row.account_status === 'locked' ? 0 : row.failed_logins) + 1;
    logAudit(db, row.user_id, 'LOGIN_FAILED', 'user', row.user_id, `attempt ${failed}`);
    if (failed >= MAX_FAILED_LOGINS) {
      const until = new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString();
      db.run("UPDATE users SET failed_logins = ?, account_status = 'locked', locked_until = ? WHERE user_id = ?", failed, until, row.user_id);
      logAudit(db, row.user_id, 'ACCOUNT_LOCKED', 'user', row.user_id, `${failed} failed attempts; locked until ${until}`);
      notify(db, usersWithRole(db, 'security_staff'), { type: 'ACCOUNT_LOCKED', title: `Account locked: ${row.name}`,
        body: `${failed} failed log-in attempts. Locked for ${LOCK_MINUTES} minutes.`, entity_type: 'user', entity_id: row.user_id, link: '/audit' });
    } else {
      db.run('UPDATE users SET failed_logins = ? WHERE user_id = ?', failed, row.user_id);
    }
    throw forbidden('INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  db.run("UPDATE users SET failed_logins = 0, locked_until = NULL, account_status = CASE WHEN account_status = 'locked' THEN 'active' ELSE account_status END WHERE user_id = ?", row.user_id);
  const user = getUser(db, row.user_id);
  const auth = currentAuthority(db, user);
  if (!auth.allowed) {
    logAudit(db, user.user_id, 'LOGIN_DENIED', 'user', user.user_id, auth.reasons.join('; '));
    throw forbidden('NO_CURRENT_AUTHORITY', 'Access denied: your authority is not current', auth.reasons);
  }
  logAudit(db, user.user_id, 'LOGIN', 'user', user.user_id, '');
  logDiscrepancies(db, user);
  return user;
}

/**
 * sources disagree, e.g. the Project System lists the person as a member but the client's list has removed them.
 * Access to that project is already denied by projectAuthority; here the discrepancy is logged and Security Staff are told (once).
 */
function logDiscrepancies(db, user) {
  if (user.user_type === 'client' || !user.roles.some((r) => FIELD_ROLES.includes(r))) return;
  const rows = db.all(`SELECT p.project_id, p.name, c.organisation_name FROM project_members m JOIN projects p ON p.project_id = m.project_id
                       JOIN clients c ON c.client_id = p.client_id
                       WHERE m.user_id = ? AND m.active = 1 AND p.status = 'active'
                         AND NOT EXISTS (SELECT 1 FROM authorised_personnel a WHERE a.client_id = p.client_id AND a.user_id = m.user_id)`, user.user_id);
  for (const r of rows) {
    const key = `${user.user_id}@${r.project_id}`;
    logAudit(db, user.user_id, 'AUTHORITY_DISCREPANCY', 'project', r.project_id, `Project System: member; client list: not authorised`);
    if (!db.get("SELECT 1 AS ok FROM notifications WHERE type = 'AUTHORITY_DISCREPANCY' AND entity_id = ? AND read_at IS NULL", key)) {
      notify(db, usersWithRole(db, 'security_staff'), { type: 'AUTHORITY_DISCREPANCY', title: `Authority sources disagree: ${user.name}`,
        body: `${user.name} is a member of ${r.name} in the Project System but is not on the client's list of authorised personnel. Access to that project is denied.`,
        entity_type: 'user', entity_id: key, link: '/audit' });
    }
  }
}

export function grantEmergencyAccess(db, supervisor, { granted_to, project_id, reason, hours = 8 }) {
  if (!reason || !granted_to || !project_id) throw badRequest('MISSING_FIELDS', 'granted_to, project_id and reason are required');
  hours = Number(hours);
  if (!(hours > 0 && hours <= 24)) throw badRequest('INVALID_DURATION', 'Emergency access lasts between 1 and 24 hours');
  const grantee = getUser(db, granted_to);
  if (!grantee) throw notFound('User');
  const auth = currentAuthority(db, grantee);
  if (!auth.allowed) throw forbidden('NO_CURRENT_AUTHORITY', 'Emergency access cannot be granted to someone without current authority', auth.reasons);
  if (!db.get('SELECT 1 AS ok FROM projects WHERE project_id = ?', project_id)) throw notFound('Project');
  const grant_id = newId('EA');
  const start = new Date();
  const expiry = new Date(start.getTime() + hours * 3600_000);
  db.run(`INSERT INTO emergency_access (grant_id, granted_by, granted_to, project_id, reason, start_time, expiry_time)
          VALUES (?,?,?,?,?,?,?)`, grant_id, supervisor.user_id, granted_to, project_id, reason, start.toISOString(), expiry.toISOString());
  logAudit(db, supervisor.user_id, 'GRANT_EMERGENCY_ACCESS', 'project', project_id, `${grant_id} to ${granted_to} for ${hours}h: ${reason}`);
  notify(db, usersWithRole(db, 'security_staff'), { type: 'REVIEW_EMERGENCY_ACCESS', task: true, title: `Review emergency access ${grant_id}`,
    body: `${supervisor.name} granted ${hours}h access to ${project_id}: ${reason}`, entity_type: 'emergency_access', entity_id: grant_id, link: '/emergency-access' });
  notify(db, [granted_to], { type: 'EMERGENCY_ACCESS_GRANTED', title: `Emergency access to ${project_id} for ${hours}h`,
    body: `Granted by ${supervisor.name}. Expires ${expiry.toISOString().slice(0, 16).replace('T', ' ')} UTC.`, entity_type: 'project', entity_id: project_id, link: `/projects/${project_id}` });
  return db.get('SELECT * FROM emergency_access WHERE grant_id = ?', grant_id);
}

export function listEmergencyAccess(db) {
  return db.all(`SELECT e.*, g.name AS granted_by_name, t.name AS granted_to_name, r.name AS reviewed_by_name
                 FROM emergency_access e JOIN users g ON g.user_id = e.granted_by JOIN users t ON t.user_id = e.granted_to
                 LEFT JOIN users r ON r.user_id = e.reviewed_by ORDER BY e.start_time DESC`);
}

export function reviewEmergencyAccess(db, security, grantId, note) {
  const g = db.get('SELECT * FROM emergency_access WHERE grant_id = ?', grantId);
  if (!g) throw notFound('Emergency access grant');
  db.run('UPDATE emergency_access SET is_reviewed = 1, reviewed_by = ?, review_note = ? WHERE grant_id = ?', security.user_id, note || '', grantId);
  logAudit(db, security.user_id, 'REVIEW_EMERGENCY_ACCESS', 'project', g.project_id, `${grantId}: ${note || ''}`);
  closeTasks(db, 'REVIEW_EMERGENCY_ACCESS', grantId);
  return db.get('SELECT * FROM emergency_access WHERE grant_id = ?', grantId);
}

export function revokeEmergencyAccess(db, user, grantId) {
  const g = db.get('SELECT * FROM emergency_access WHERE grant_id = ?', grantId);
  if (!g) throw notFound('Emergency access grant');
  if (g.expiry_time <= nowIso()) throw conflict('ALREADY_EXPIRED', 'This grant has already expired');
  db.run('UPDATE emergency_access SET expiry_time = ? WHERE grant_id = ?', nowIso(), grantId);
  logAudit(db, user.user_id, 'REVOKE_EMERGENCY_ACCESS', 'project', g.project_id, grantId);
  closeTasks(db, 'REVIEW_EMERGENCY_ACCESS', grantId, 'not_applicable');
  return db.get('SELECT * FROM emergency_access WHERE grant_id = ?', grantId);
}

/** StaffIdentifier.linkToPerson: a duplicate identifier is re-pointed to one person; history stays in the audit log. */
export function identifiersFor(db, userId) {
  return db.all('SELECT * FROM staff_identifiers WHERE user_id = ? ORDER BY is_primary DESC, identifier', userId);
}

export function linkIdentifier(db, actor, { identifier, user_id, issued_by }) {
  if (!identifier || !user_id || !issued_by) throw badRequest('MISSING_FIELDS', 'identifier, user_id and issued_by are required');
  if (!db.get('SELECT 1 AS ok FROM users WHERE user_id = ?', user_id)) throw notFound('User');
  const existing = db.get('SELECT * FROM staff_identifiers WHERE identifier = ?', identifier);
  if (existing && existing.user_id !== user_id) {
    db.run('UPDATE staff_identifiers SET user_id = ?, is_primary = 0 WHERE identifier = ?', user_id, identifier);
  } else if (!existing) {
    db.run('INSERT INTO staff_identifiers (identifier, user_id, issued_by, is_primary) VALUES (?,?,?,0)', identifier, user_id, issued_by);
  }
  logAudit(db, actor.user_id, 'LINK_IDENTIFIER', 'user', user_id, `${identifier} (${issued_by})${existing ? ' re-linked from ' + existing.user_id : ''}`);
  return identifiersFor(db, user_id);
}

export const isAuthorisedByClient = (db, userId, clientId) =>
  !!db.get('SELECT 1 AS ok FROM authorised_personnel WHERE client_id = ? AND user_id = ?', clientId, userId);

export function authorisedList(db, clientId) {
  return db.all(`SELECT a.user_id, a.added_at, u.name, u.user_type, u.discipline, u.expertise,
                        COALESCE(o.name, p.name) AS organisation
                 FROM authorised_personnel a JOIN users u ON u.user_id = a.user_id
                 LEFT JOIN offices o ON o.office_id = u.office_id LEFT JOIN partner_organisations p ON p.partner_org_id = u.partner_org_id
                 WHERE a.client_id = ? ORDER BY u.name`, clientId);
}

export function personnelDirectory(db) {
  return db.all(`SELECT u.user_id, u.name, u.user_type, u.discipline, u.expertise, COALESCE(o.name, p.name) AS organisation
                 FROM users u LEFT JOIN offices o ON o.office_id = u.office_id
                 LEFT JOIN partner_organisations p ON p.partner_org_id = u.partner_org_id
                 WHERE u.user_type <> 'client' ORDER BY u.name`);
}

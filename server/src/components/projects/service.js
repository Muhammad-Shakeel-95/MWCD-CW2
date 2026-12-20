// Projects component: Record Decisions (<<extend>> Authorise Temporary Exception), project membership.
import { badRequest, conflict, forbidden, notFound, newId, today } from '../../util.js';
import { logAudit, getRetentionPolicy } from '../audit/service.js';
import { projectAuthority, requireProjectAuthority, canInvestigate } from '../identity/service.js';
import { notify, usersWithRole, closeTasks } from '../notifications/service.js';
import { hasRole } from '../../auth.js';

function projectMembers(db, projectId) {
  return db.all(`SELECT m.user_id, m.active, u.name, u.user_type, COALESCE(o.name, po.name) AS organisation,
                   (SELECT group_concat(role, ', ') FROM user_roles r WHERE r.user_id = u.user_id) AS roles,
                   EXISTS(SELECT 1 FROM authorised_personnel a WHERE a.client_id = p.client_id AND a.user_id = u.user_id) AS client_authorised
                 FROM project_members m JOIN projects p ON p.project_id = m.project_id JOIN users u ON u.user_id = m.user_id
                 LEFT JOIN offices o ON o.office_id = u.office_id
                 LEFT JOIN partner_organisations po ON po.partner_org_id = u.partner_org_id WHERE m.project_id = ? ORDER BY u.name`, projectId);
}

export function getProject(db, user, projectId) {
  const p = db.get(`SELECT p.*, c.organisation_name AS client_name, o.name AS office_name, u.name AS manager_name
                    FROM projects p JOIN clients c ON c.client_id = p.client_id JOIN offices o ON o.office_id = p.office_id
                    JOIN users u ON u.user_id = p.manager_id WHERE p.project_id = ?`, projectId);
  if (!p) throw notFound('Project');
  const allowed = user.user_type === 'client' ? user.client_id === p.client_id
    : canInvestigate(user) || projectAuthority(db, user, projectId).allowed;
  if (!allowed) throw notFound('Project');
  p.authority = projectAuthority(db, user, projectId);
  p.members = projectMembers(db, projectId);
  p.decisions = listDecisions(db, projectId);
  p.installations = db.all('SELECT * FROM installations WHERE client_id = ?', p.client_id);
  p.inspections = db.all('SELECT inspection_id, start_date, status FROM inspections WHERE project_id = ? ORDER BY start_date DESC', projectId);
  return p;
}

export function listDecisions(db, projectId) {
  return db.all(`SELECT d.*, r.name AS recorded_by_name, a.name AS authorised_by_name FROM decisions d
                 JOIN users r ON r.user_id = d.recorded_by LEFT JOIN users a ON a.user_id = d.authorised_by
                 WHERE d.project_id = ? ORDER BY d.decision_date DESC`, projectId);
}

/** Record Decisions. A departure from the approved procedure is saved as an exception awaiting a Supervisor (1a). */
export function recordDecision(db, user, projectId, body) {
  const { description, is_temporary_exception, expiry_date, version_id, inspection_id } = body;
  if (user.user_type === 'client') throw forbidden('EMPLOYEES_AND_PARTNERS_ONLY', 'Decisions are recorded by employees and approved partners');
  if (!description) throw badRequest('MISSING_FIELDS', 'description is required');
  requireProjectAuthority(db, user, projectId);
  if (db.get('SELECT status FROM projects WHERE project_id = ?', projectId).status === 'closed') throw conflict('PROJECT_ARCHIVED', 'The project is archived');
  if (version_id && !db.get('SELECT 1 AS ok FROM procedure_versions WHERE version_id = ?', version_id)) throw badRequest('UNKNOWN_VERSION', `Version ${version_id} not found`);
  if (inspection_id && !db.get('SELECT 1 AS ok FROM inspections WHERE inspection_id = ? AND project_id = ?', inspection_id, projectId))
    throw badRequest('UNKNOWN_INSPECTION', `Inspection ${inspection_id} is not part of this project`);
  const decision_id = newId('DEC');
  db.run(`INSERT INTO decisions (decision_id, project_id, recorded_by, description, is_temporary_exception, version_id, inspection_id)
          VALUES (?,?,?,?,?,?,?)`, decision_id, projectId, user.user_id, description, is_temporary_exception ? 1 : 0, version_id || null, inspection_id || null);
  logAudit(db, user.user_id, 'RECORD_DECISION', inspection_id ? 'inspection' : 'project', inspection_id || projectId, `${decision_id}: ${description}`);
  if (is_temporary_exception) {
    if (hasRole(user, 'supervisor') && expiry_date) return authoriseTemporaryException(db, user, decision_id, { expiry_date });
    notify(db, usersWithRole(db, 'supervisor'), { type: 'AUTHORISE_EXCEPTION', task: true, title: `Authorise temporary exception ${decision_id}`,
      body: description, entity_type: 'decision', entity_id: decision_id, link: `/projects/${projectId}`, exclude: user.user_id });
  }
  return db.get('SELECT * FROM decisions WHERE decision_id = ?', decision_id);
}

/** Authorise Temporary Exception (Decision.authorise): a Supervisor sets the expiry date. */
export function authoriseTemporaryException(db, supervisor, decisionId, { expiry_date }) {
  if (!hasRole(supervisor, 'supervisor')) throw forbidden('SUPERVISOR_REQUIRED', 'Only a Supervisor can authorise a temporary exception');
  const d = db.get('SELECT * FROM decisions WHERE decision_id = ?', decisionId);
  if (!d) throw notFound('Decision');
  requireProjectAuthority(db, supervisor, d.project_id);
  if (!d.is_temporary_exception) throw conflict('NOT_AN_EXCEPTION', 'This decision does not depart from the approved procedure');
  if (d.authorised_by) throw conflict('ALREADY_AUTHORISED', 'This exception is already authorised');
  if (!expiry_date) throw badRequest('EXPIRY_REQUIRED', 'A temporary exception needs an expiry date');
  if (expiry_date < today()) throw badRequest('EXPIRY_IN_PAST', 'The expiry date is in the past');
  db.run('UPDATE decisions SET authorised_by = ?, expiry_date = ? WHERE decision_id = ?', supervisor.user_id, expiry_date, decisionId);
  closeTasks(db, 'AUTHORISE_EXCEPTION', decisionId);
  logAudit(db, supervisor.user_id, 'AUTHORISE_EXCEPTION', d.inspection_id ? 'inspection' : 'project', d.inspection_id || d.project_id,
    `${decisionId}: ${d.description} (expires ${expiry_date})`);
  const eng = d.inspection_id && db.get('SELECT engineer_id FROM inspections WHERE inspection_id = ?', d.inspection_id).engineer_id;
  notify(db, [d.recorded_by, eng], { type: 'EXCEPTION_AUTHORISED', title: `Temporary exception ${decisionId} authorised`, body: `${d.description} (expires ${expiry_date})`,
    entity_type: 'decision', entity_id: decisionId, link: d.inspection_id ? `/inspections/${d.inspection_id}` : `/projects/${d.project_id}`, exclude: supervisor.user_id });
  return db.get('SELECT * FROM decisions WHERE decision_id = ?', decisionId);
}

function requireManager(db, pm, projectId) {
  const p = db.get('SELECT manager_id FROM projects WHERE project_id = ?', projectId);
  if (!p) throw notFound('Project');
  if (p.manager_id !== pm.user_id) throw forbidden('PROJECT_MANAGER_ONLY', "Only the project's manager can do this");
}

/** Project.addMember / removeMember: membership as kept by the Project System. */
export function setMember(db, pm, projectId, userId, active) {
  requireManager(db, pm, projectId);
  if (!db.get("SELECT 1 AS ok FROM users WHERE user_id = ? AND user_type <> 'client'", userId)) throw notFound('User');
  db.run(`INSERT INTO project_members (project_id, user_id, active) VALUES (?,?,?)
          ON CONFLICT(project_id, user_id) DO UPDATE SET active = excluded.active`, projectId, userId, active ? 1 : 0);
  logAudit(db, pm.user_id, active ? 'ADD_MEMBER' : 'REMOVE_MEMBER', 'project', projectId, userId);
  // read directly: the manager may just have removed their own membership
  return projectMembers(db, projectId);
}

/** Archive Project: kept for the board's retention period; never archived while a dispute is open. */
export function archiveProject(db, pm, projectId) {
  requireManager(db, pm, projectId);
  const p = db.get('SELECT status, on_dispute_hold FROM projects WHERE project_id = ?', projectId);
  if (p.on_dispute_hold) throw conflict('DISPUTE_HOLD', 'The project is on dispute hold and cannot be archived');
  if (p.status === 'closed') throw conflict('ALREADY_ARCHIVED', 'The project is already archived');
  const years = getRetentionPolicy(db, 'project').retention_years;
  const until = `${Number(today().slice(0, 4)) + years}${today().slice(4)}`;
  db.run("UPDATE projects SET status = 'closed', retention_until = ? WHERE project_id = ?", until, projectId);
  logAudit(db, pm.user_id, 'ARCHIVE_PROJECT', 'project', projectId, `retained until ${until}`);
  return getProject(db, pm, projectId);
}

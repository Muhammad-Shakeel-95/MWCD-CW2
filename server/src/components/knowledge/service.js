// Knowledge component: Discover Resource, Submit Procedure Revision, Adapt Procedure, Approve Revision
// (<<include>> Check Reviewer Independence), Publish Approved Revision, Request Withdrawal of Contribution, Withdraw Partner Contribution.
import { badRequest, conflict, forbidden, notFound, newId, versionHash, variantHash, today } from '../../util.js';
import { logAudit } from '../audit/service.js';
import { projectAuthority, canInvestigate } from '../identity/service.js';
import { notify, usersWithRole, projectManagerOf, closeTasks } from '../notifications/service.js';

export const REQUIRED_APPROVALS = 2;

/** A restricted resource is visible only to people currently authorised on its project (Security Staff investigate everything). */
export function canSeeResource(db, user, resource) {
  if (!resource.is_restricted) return true;
  if (canInvestigate(user)) return true;
  return projectAuthority(db, user, resource.project_id).allowed;
}

export function discoverResource(db, user, q = '') {
  const like = `%${q.trim()}%`;
  const rows = db.all(`SELECT r.*, o.name AS owner_office_name,
                         (SELECT version_no FROM procedure_versions v WHERE v.procedure_id = r.resource_id AND v.status = 'published') AS published_version
                       FROM resources r LEFT JOIN offices o ON o.office_id = r.owner_office
                       WHERE r.title LIKE ? OR r.summary LIKE ? ORDER BY r.title`, like, like);
  // Restricted resources the user may not see are removed completely: not even the title or a count is returned.
  return rows.filter((r) => canSeeResource(db, user, r)).map(({ project_id, ...r }) => r);
}

/** Discover Resource also finds experts. Project history is generalised for projects the searcher cannot see. */
export function discoverExperts(db, user, q = '') {
  const like = `%${q.trim()}%`;
  return db.all(`SELECT u.user_id, u.name, u.expertise, u.discipline, COALESCE(o.name, p.name) AS organisation
                 FROM users u JOIN user_roles r ON r.user_id = u.user_id AND r.role IN ('specialist','engineer') AND u.expertise IS NOT NULL
                 LEFT JOIN offices o ON o.office_id = u.office_id LEFT JOIN partner_organisations p ON p.partner_org_id = u.partner_org_id
                 WHERE u.expertise LIKE ? OR u.discipline LIKE ? OR u.name LIKE ? GROUP BY u.user_id ORDER BY u.name`, like, like, like)
    .map((e) => {
      const projects = db.all(`SELECT p.project_id, p.name, p.is_restricted, c.organisation_name AS client,
                                 (SELECT count(*) FROM inspections i WHERE i.project_id = p.project_id AND i.engineer_id = ?) AS inspections
                               FROM project_members m JOIN projects p ON p.project_id = m.project_id JOIN clients c ON c.client_id = p.client_id
                               WHERE m.user_id = ?`, e.user_id, e.user_id);
      const visible = [], hidden = { projects: 0, inspections: 0 };
      for (const p of projects) {
        if (!p.is_restricted || projectAuthority(db, user, p.project_id).allowed || canInvestigate(user)) visible.push({ project: p.name, client: p.client, inspections: p.inspections });
        else { hidden.projects++; hidden.inspections += p.inspections; }
      }
      const history = [...visible];
      if (hidden.projects) history.push({ project: `${hidden.projects} restricted project(s)`, client: 'confidential client', inspections: hidden.inspections, generalised: true });
      return { ...e, history };
    });
}

function getResourceChecked(db, user, id) {
  const r = db.get('SELECT * FROM resources WHERE resource_id = ?', id);
  if (!r || !canSeeResource(db, user, r)) throw notFound('Resource'); // 404, not 403: do not confirm it exists
  return r;
}

/** Throws 404 (named `what`) unless the user may see the procedure. */
export function requireProcedureVisible(db, user, procedureId, what = 'Resource') {
  const r = db.get('SELECT * FROM resources WHERE resource_id = ?', procedureId);
  if (!r || !canSeeResource(db, user, r)) throw notFound(what);
}

export function sectionsOf(db, versionId) {
  return db.all(`SELECT s.*, u.name AS contributor_name, p.name AS owner_partner_name, c.organisation_name AS owner_client_name
                 FROM sections s JOIN users u ON u.user_id = s.contributed_by
                 LEFT JOIN partner_organisations p ON p.partner_org_id = s.owner_partner_id
                 LEFT JOIN clients c ON c.client_id = s.owner_client_id
                 WHERE s.version_id = ? ORDER BY s.seq`, versionId);
}

export function getVersion(db, versionId) {
  const v = db.get(`SELECT v.*, u.name AS submitted_by_name, pb.name AS published_by_name FROM procedure_versions v
                    JOIN users u ON u.user_id = v.submitted_by LEFT JOIN users pb ON pb.user_id = v.published_by
                    WHERE v.version_id = ?`, versionId);
  if (!v) throw notFound('Procedure version');
  v.sections = sectionsOf(db, versionId);
  v.approvals = db.all(`SELECT a.*, u.name AS reviewer_name FROM approvals a JOIN users u ON u.user_id = a.reviewer_id
                        WHERE a.version_id = ? ORDER BY a.approval_date`, versionId);
  v.hash_verified = versionHash(v.title, v.sections) === v.content_hash;
  return v;
}

/** Version read through the API: the user must be allowed to see the procedure it belongs to. */
export function getVersionChecked(db, user, versionId) {
  const v = db.get('SELECT procedure_id FROM procedure_versions WHERE version_id = ?', versionId);
  if (!v) throw notFound('Procedure version');
  getResourceChecked(db, user, v.procedure_id);
  const out = getVersion(db, versionId);
  const prev = db.get('SELECT version_id FROM procedure_versions WHERE procedure_id = ? AND version_no = ?', out.procedure_id, out.version_no - 1);
  out.changes_from_previous = prev ? diffSections(getVersion(db, prev.version_id), out) : [];
  return out;
}

export function diffSections(a, b) {
  const changes = [];
  const max = Math.max(a.sections.length, b.sections.length);
  for (let i = 0; i < max; i++) {
    const x = a.sections[i], y = b.sections[i];
    if (!x) changes.push({ seq: y.seq, title: y.title, change: 'added', after: y.body });
    else if (!y) changes.push({ seq: x.seq, title: x.title, change: 'removed', before: x.body });
    else if (x.title !== y.title || x.body !== y.body) changes.push({ seq: x.seq, title: y.title, change: 'changed', before: x.body, after: y.body });
  }
  return changes;
}

export function getProcedure(db, user, id) {
  const r = getResourceChecked(db, user, id);
  if (r.resource_type !== 'procedure') return { ...r, versions: [] };
  const versions = db.all('SELECT version_id FROM procedure_versions WHERE procedure_id = ? ORDER BY version_no DESC', id)
    .map((v) => getVersion(db, v.version_id));
  const variants = db.all(`SELECT a.*, u.name AS created_by_name, ap.name AS approved_by_name, o.name AS adapting_office_name,
                             v.version_no AS base_version_no,
                             (SELECT group_concat(i.name, ', ') FROM variant_installations vi JOIN installations i ON i.installation_id = vi.installation_id WHERE vi.variant_id = a.variant_id) AS installations
                           FROM approved_variants a JOIN procedure_versions v ON v.version_id = a.base_version_id
                           JOIN users u ON u.user_id = a.created_by LEFT JOIN users ap ON ap.user_id = a.approved_by
                           LEFT JOIN offices o ON o.office_id = a.adapting_office
                           WHERE v.procedure_id = ? ORDER BY a.variant_id`, id);
  const withdrawals = db.all(`SELECT w.*, p.name AS partner_name, u.name AS requested_by_name FROM withdrawal_requests w
                              JOIN partner_organisations p ON p.partner_org_id = w.partner_org_id JOIN users u ON u.user_id = w.requested_by
                              WHERE w.procedure_id = ? ORDER BY w.request_date DESC`, id);
  return { ...r, versions, variants, withdrawals };
}

function withdrawnPartners(db, procedureId) {
  return db.all("SELECT DISTINCT partner_org_id FROM withdrawal_requests WHERE procedure_id = ? AND status = 'processed'", procedureId)
    .map((r) => r.partner_org_id);
}

/**
 * body: { title, sections: [{ from_section_id? | title, body, owner_type, owner_partner_id?, owner_client_id?, usage_restriction?, is_appendix? }],
 *         is_correction? }
 * Unchanged carried-over sections keep their original contributor; edited or new ones are credited to the author.
 */
export function submitRevision(db, author, procedureId, body) {
  const proc = db.get('SELECT * FROM procedures WHERE procedure_id = ?', procedureId);
  if (!proc) throw notFound('Procedure');
  const { title, sections } = body;
  if (!title || !Array.isArray(sections) || sections.length === 0) throw badRequest('MISSING_FIELDS', 'title and at least one section are required');
  const withdrawn = withdrawnPartners(db, procedureId);
  const rows = sections.map((s, i) => {
    let base = {};
    if (s.from_section_id) {
      base = db.get('SELECT * FROM sections WHERE section_id = ?', s.from_section_id);
      if (!base) throw badRequest('UNKNOWN_SECTION', `Section ${s.from_section_id} not found`);
      if (base.is_withdrawn) throw conflict('PARTNER_CONTENT_WITHDRAWN', `Section "${base.title}" was withdrawn by its owner and cannot be reused`);
    }
    const row = {
      seq: i + 1,
      title: s.title ?? base.title,
      body: s.body ?? base.body,
      owner_type: s.owner_type ?? base.owner_type ?? 'asterion',
      owner_partner_id: s.owner_partner_id ?? base.owner_partner_id ?? null,
      owner_client_id: s.owner_client_id ?? base.owner_client_id ?? null,
      usage_restriction: s.usage_restriction ?? base.usage_restriction ?? null,
      is_appendix: s.is_appendix ?? base.is_appendix ?? 0,
    };
    const unchanged = s.from_section_id && row.title === base.title && row.body === base.body;
    row.contributed_by = unchanged ? base.contributed_by : author.user_id;
    if (row.owner_type === 'partner' && withdrawn.includes(row.owner_partner_id))
      throw conflict('PARTNER_CONTENT_WITHDRAWN', `Partner ${row.owner_partner_id} has withdrawn its contribution`);
    if (row.owner_type === 'client' && !row.is_appendix)
      throw conflict('CLIENT_CONTENT_NOT_REUSABLE', 'Client-supplied content may only appear as a client appendix, never in shared guidance');
    if (row.owner_type === 'client' && !unchanged && s.from_section_id)
      throw conflict('CLIENT_CONTENT_NOT_REUSABLE', 'Client-supplied appendix is view only and cannot be edited');
    // client-supplied content always carries the view-only tag
    if (row.owner_type === 'client' && !row.usage_restriction) row.usage_restriction = 'view only: no reuse in shared guidance';
    return row;
  });
  return db.tx(() => {
    const no = (db.get('SELECT MAX(version_no) AS n FROM procedure_versions WHERE procedure_id = ?', procedureId).n || 0) + 1;
    const version_id = `PV-${procedureId.replace(/^PROC-/, '')}-${no}`;
    const hash = versionHash(title, rows);
    db.run(`INSERT INTO procedure_versions (version_id, procedure_id, version_no, title, content_hash, status, submitted_by, is_correction)
            VALUES (?,?,?,?,?,'under_review',?,?)`, version_id, procedureId, no, title, hash, author.user_id, body.is_correction ? 1 : 0);
    rows.forEach((s) => db.run(`INSERT INTO sections (section_id, version_id, seq, title, body, owner_type, owner_partner_id, owner_client_id,
                                  usage_restriction, is_appendix, contributed_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      `SEC-${no}-${s.seq}-${newId('x').slice(2)}`, version_id, s.seq, s.title, s.body, s.owner_type, s.owner_partner_id,
      s.owner_client_id, s.usage_restriction, s.is_appendix ? 1 : 0, s.contributed_by));
    logAudit(db, author.user_id, 'SUBMIT_VERSION', 'procedure_version', version_id, `v${no} hash ${hash.slice(0, 12)}`);
    const contributors = new Set(rows.map((r) => r.contributed_by));
    notify(db, usersWithRole(db, 'reviewer').filter((u) => !contributors.has(u)), { type: 'REVIEW_REVISION', task: true,
      title: `Review ${title} v${no}`, body: `Submitted by ${author.name}${body.is_correction ? ' (correction)' : ''}.`,
      entity_type: 'procedure_version', entity_id: version_id, link: '/reviews', exclude: author.user_id });
    return getVersion(db, version_id);
  });
}

export function checkReviewerIndependence(db, reviewerId, versionId) {
  const v = db.get('SELECT submitted_by FROM procedure_versions WHERE version_id = ?', versionId);
  if (!v) throw notFound('Procedure version');
  const contributed = db.all('SELECT title FROM sections WHERE version_id = ? AND contributed_by = ?', versionId, reviewerId);
  const reasons = [];
  if (v.submitted_by === reviewerId) reasons.push('You submitted this version');
  contributed.forEach((s) => reasons.push(`You contributed section "${s.title}"`));
  return { independent: reasons.length === 0, reasons };
}

const newerRevision = (db, v) => db.get(`SELECT version_id, version_no, status FROM procedure_versions
  WHERE procedure_id = ? AND version_no > ? AND status IN ('under_review','approved','published') ORDER BY version_no DESC`, v.procedure_id, v.version_no);

export function reviewQueue(db, reviewer) {
  return db.all(`SELECT v.version_id, v.procedure_id, v.version_no, v.title, v.submitted_at, v.content_hash, v.is_correction,
                        u.name AS submitted_by_name,
                        (SELECT count(*) FROM approvals a WHERE a.version_id = v.version_id AND a.outcome = 'approved') AS approvals
                 FROM procedure_versions v JOIN users u ON u.user_id = v.submitted_by
                 WHERE v.status = 'under_review' ORDER BY v.submitted_at`)
    .map((v) => ({ ...v, required: REQUIRED_APPROVALS, independence: checkReviewerIndependence(db, reviewer.user_id, v.version_id),
                   newer_revision: newerRevision(db, v) || null,
                   already_reviewed: !!db.get('SELECT 1 AS ok FROM approvals WHERE version_id = ? AND reviewer_id = ?', v.version_id, reviewer.user_id) }));
}

/** outcome: approved | changes_requested | rejected (UC-A4 6, 6a). */
export function reviewVersion(db, reviewer, versionId, { outcome, content_hash, comment }) {
  const v = db.get('SELECT * FROM procedure_versions WHERE version_id = ?', versionId);
  if (!v) throw notFound('Procedure version');
  if (v.status !== 'under_review') throw conflict('NOT_UNDER_REVIEW', `Version is ${v.status.replace('_', ' ')}, not under review`);
  if (!['approved', 'changes_requested', 'rejected'].includes(outcome)) throw badRequest('INVALID_OUTCOME', 'outcome must be approved, changes_requested or rejected');
  if (outcome !== 'approved' && !comment) throw badRequest('COMMENT_REQUIRED', 'Explain what must change');
  const ind = checkReviewerIndependence(db, reviewer.user_id, versionId);
  if (!ind.independent) throw forbidden('REVIEWER_NOT_INDEPENDENT', 'You cannot review a version you contributed to; ask the Author to assign another reviewer', ind.reasons);
  // An approval is tied to the exact content the reviewer saw: different copies cannot both be approved.
  if (content_hash !== v.content_hash) throw conflict('STALE_COPY', 'The copy you reviewed is not the current content of this version', { expected: v.content_hash, got: content_hash });
  // a newer revision exists, so approving this one is refused and the reviewer is pointed at the latest.
  const newer = newerRevision(db, v);
  if (newer && outcome === 'approved') throw conflict('NEWER_REVISION_EXISTS', `Version ${newer.version_no} has been submitted since; review that one instead`, { latest: newer.version_id });
  if (db.get('SELECT 1 AS ok FROM approvals WHERE version_id = ? AND reviewer_id = ?', versionId, reviewer.user_id))
    throw conflict('ALREADY_REVIEWED', 'You have already reviewed this version');
  return db.tx(() => {
    db.run(`INSERT INTO approvals (approval_id, version_id, reviewer_id, approved_content_hash, outcome, comment) VALUES (?,?,?,?,?,?)`,
      newId('APR'), versionId, reviewer.user_id, v.content_hash, outcome, comment || null);
    if (outcome !== 'approved') {
      db.run('UPDATE procedure_versions SET status = ? WHERE version_id = ?', outcome, versionId);
      closeTasks(db, 'REVIEW_REVISION', versionId, 'not_applicable');
      notify(db, [v.submitted_by], { type: 'REVISION_RETURNED', title: `${v.title} v${v.version_no}: ${outcome.replace('_', ' ')}`,
        body: `${reviewer.name}: ${comment}`, entity_type: 'procedure_version', entity_id: versionId, link: `/resources/${v.procedure_id}` });
    } else {
      const n = db.get("SELECT count(*) AS n FROM approvals WHERE version_id = ? AND outcome = 'approved'", versionId).n;
      if (n >= REQUIRED_APPROVALS) {
        db.run("UPDATE procedure_versions SET status = 'approved', approval_date = date('now') WHERE version_id = ?", versionId);
        closeTasks(db, 'REVIEW_REVISION', versionId);
        notify(db, usersWithRole(db, 'knowledge_steward'), { type: 'PUBLISH_REVISION', task: true, title: `Publish ${v.title} v${v.version_no}`,
          body: `${n} independent approvals recorded.`, entity_type: 'procedure_version', entity_id: versionId, link: '/publishing' });
      }
    }
    logAudit(db, reviewer.user_id, { approved: 'APPROVE_VERSION', rejected: 'REJECT_VERSION', changes_requested: 'REQUEST_CHANGES' }[outcome],
      'procedure_version', versionId, comment || '');
    return getVersion(db, versionId);
  });
}

/** body: { publication_type: 'standard'|'mandatory', adoption_deadline } (UC-A5 step 3, 3a). */
export function publishVersion(db, steward, versionId, body = {}) {
  const v = db.get('SELECT * FROM procedure_versions WHERE version_id = ?', versionId);
  if (!v) throw notFound('Procedure version');
  if (v.status !== 'approved') throw conflict('NOT_APPROVED', `Only approved versions can be published (status: ${v.status.replace('_', ' ')})`);
  const type = body.publication_type || 'standard';
  if (!['standard', 'mandatory'].includes(type)) throw badRequest('INVALID_TYPE', 'publication_type must be standard or mandatory');
  if (type === 'mandatory' && !body.adoption_deadline) throw badRequest('DEADLINE_REQUIRED', 'A mandatory publication needs an adoption deadline');
  if (type === 'mandatory' && body.adoption_deadline < today()) throw badRequest('DEADLINE_IN_PAST', 'The adoption deadline is in the past');
  // sections withdrawn by a partner block publication until they are replaced.
  const blocked = db.all('SELECT title FROM sections WHERE version_id = ? AND is_withdrawn = 1', versionId);
  if (blocked.length) throw conflict('WITHDRAWN_CONTENT', 'Publication blocked: replace the withdrawn partner sections first', blocked.map((s) => s.title));
  return db.tx(() => {
    db.run("UPDATE procedure_versions SET status = 'superseded' WHERE procedure_id = ? AND status = 'published'", v.procedure_id);
    db.run(`UPDATE procedure_versions SET status = 'published', published_at = datetime('now'), published_by = ?, publication_type = ?,
            is_mandatory = ?, adoption_deadline = ? WHERE version_id = ?`,
      steward.user_id, type, type === 'mandatory' ? 1 : 0, type === 'mandatory' ? body.adoption_deadline : null, versionId);
    // Active work stays on its version; every project using the procedure is notified.
    const affected = db.all(`SELECT i.inspection_id, i.project_id, i.engineer_id, inst.name AS installation_name FROM inspections i
                             JOIN procedure_versions pv ON pv.version_id = i.version_id JOIN installations inst ON inst.installation_id = i.installation_id
                             WHERE pv.procedure_id = ? AND i.version_id <> ? AND i.status = 'in_progress'`, v.procedure_id, versionId);
    const reason = `Version ${v.version_no} published${v.is_correction ? ' (correction)' : ''}${type === 'mandatory' ? `, mandatory: adopt by ${body.adoption_deadline}` : ''}`;
    for (const projectId of new Set(affected.map((a) => a.project_id))) {
      const items = affected.filter((a) => a.project_id === projectId);
      notify(db, [projectManagerOf(db, projectId), ...items.map((a) => a.engineer_id)], { type: 'VERSION_PUBLISHED',
        title: `${v.title} v${v.version_no} published`, body: `${reason}. Active work stays on its version: ${items.map((a) => a.installation_name).join(', ')}`,
        due_date: type === 'mandatory' ? body.adoption_deadline : null, entity_type: 'project', entity_id: projectId, link: `/projects/${projectId}` });
      logAudit(db, steward.user_id, 'NOTIFY_AFFECTED', 'project', projectId, reason);
    }
    closeTasks(db, 'PUBLISH_REVISION', versionId);
    logAudit(db, steward.user_id, 'PUBLISH_VERSION', 'procedure_version', versionId, `${type}; ${affected.length} active inspection(s) notified`);
    return { version: getVersion(db, versionId), affected };
  });
}

export function adaptProcedure(db, user, body) {
  const { base_version_id, title, body: text, is_translation, language, region, local_modification, installation_ids = [] } = body;
  if (!base_version_id || !title || !text) throw badRequest('MISSING_FIELDS', 'base_version_id, title and body are required');
  if (!region) throw badRequest('REGION_REQUIRED', 'State the region where the variant applies');
  const base = db.get('SELECT * FROM procedure_versions WHERE version_id = ?', base_version_id);
  if (!base) throw notFound('Base version');
  if (base.status !== 'published') throw conflict('BASE_NOT_PUBLISHED', 'Variants must adapt the published master version');
  for (const i of installation_ids)
    if (!db.get('SELECT 1 AS ok FROM installations WHERE installation_id = ?', i)) throw badRequest('UNKNOWN_INSTALLATION', `Installation ${i} not found`);
  const existing = db.get(`SELECT variant_id, title FROM approved_variants WHERE base_version_id = ? AND region = ? AND COALESCE(language,'') = ?
                           AND status <> 'rejected'`, base_version_id, region, language || '');
  if (existing && !body.revise)
    throw conflict('VARIANT_EXISTS', `"${existing.title}" already adapts this version for ${region}: revise it instead`, { variant_id: existing.variant_id });
  const variant_id = newId('AV');
  const hash = variantHash({ base_version_id, title, body: text, local_modification: local_modification || null, language: language || null, region });
  db.tx(() => {
    db.run(`INSERT INTO approved_variants (variant_id, base_version_id, title, is_translation, language, region, local_modification, body, created_by, adapting_office, content_hash)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`, variant_id, base_version_id, title, is_translation ? 1 : 0, language || null, region,
      local_modification || null, text, user.user_id, user.office_id || null, hash);
    installation_ids.forEach((i) => db.run('INSERT INTO variant_installations (variant_id, installation_id) VALUES (?,?)', variant_id, i));
    logAudit(db, user.user_id, 'ADAPT_PROCEDURE', 'procedure_version', base_version_id, `${variant_id}: ${title}`);
    notify(db, regionalLeadsFor(db, region), { type: 'APPROVE_VARIANT', task: true, title: `Approve variant: ${title}`,
      body: `${region}${language ? ' · ' + language : ''} · by ${user.name}`, entity_type: 'variant', entity_id: variant_id, link: '/variants', exclude: user.user_id });
  });
  return db.get('SELECT * FROM approved_variants WHERE variant_id = ?', variant_id);
}

/** A variant with its installations and a check that its content still matches the hash recorded at submission. */
export function getVariant(db, variantId) {
  const v = db.get(`SELECT a.*, u.name AS created_by_name, ap.name AS approved_by_name, o.name AS adapting_office_name, pv.version_no AS base_version_no, pv.procedure_id
                    FROM approved_variants a JOIN procedure_versions pv ON pv.version_id = a.base_version_id JOIN users u ON u.user_id = a.created_by
                    LEFT JOIN users ap ON ap.user_id = a.approved_by LEFT JOIN offices o ON o.office_id = a.adapting_office WHERE a.variant_id = ?`, variantId);
  if (!v) throw notFound('Variant');
  v.installations = db.all(`SELECT i.installation_id, i.name FROM variant_installations vi JOIN installations i ON i.installation_id = vi.installation_id
                            WHERE vi.variant_id = ?`, variantId);
  v.hash_verified = variantHash(v) === v.content_hash;
  return v;
}

/** Approved variants an inspection at this installation may follow (approved, applies there, not awaiting rework). */
export function applicableVariants(db, installationId, procedureId = 'PROC-PRV') {
  return db.all(`SELECT a.variant_id FROM approved_variants a JOIN variant_installations vi ON vi.variant_id = a.variant_id
                 JOIN procedure_versions pv ON pv.version_id = a.base_version_id
                 WHERE vi.installation_id = ? AND pv.procedure_id = ? AND a.status = 'approved' AND a.needs_rework = 0
                 ORDER BY a.approval_date DESC, a.rowid DESC`, installationId, procedureId).map((r) => getVariant(db, r.variant_id));
}

const leadRegion = (db, userId) => db.get('SELECT o.region FROM users u JOIN offices o ON o.office_id = u.office_id WHERE u.user_id = ?', userId)?.region;
const regionalLeadsFor = (db, region) => usersWithRole(db, 'regional_lead').filter((u) => leadRegion(db, u) === region);

/** A Regional Engineering Lead approves variants for their own region only, and never their own variant. */
export function approveVariant(db, lead, variantId, approve = true) {
  const v = db.get('SELECT * FROM approved_variants WHERE variant_id = ?', variantId);
  if (!v) throw notFound('Variant');
  if (v.status !== 'submitted') throw conflict('ALREADY_DECIDED', `Variant is ${v.status}`);
  const region = leadRegion(db, lead.user_id);
  if (v.region && v.region !== region) throw forbidden('WRONG_REGION', `This variant applies to ${v.region}; you lead ${region}`);
  if (v.created_by === lead.user_id) throw forbidden('REVIEWER_NOT_INDEPENDENT', 'You cannot approve a variant you created');
  db.run("UPDATE approved_variants SET status = ?, approved_by = ?, approval_date = date('now') WHERE variant_id = ?",
    approve ? 'approved' : 'rejected', lead.user_id, variantId);
  closeTasks(db, 'APPROVE_VARIANT', variantId);
  notify(db, [v.created_by], { type: 'VARIANT_DECIDED', title: `Variant ${approve ? 'approved' : 'rejected'}: ${v.title}`,
    body: `By ${lead.name}`, entity_type: 'variant', entity_id: variantId, link: '/variants' });
  logAudit(db, lead.user_id, approve ? 'APPROVE_VARIANT' : 'REJECT_VARIANT', 'procedure_version', v.base_version_id, variantId);
  return db.get('SELECT * FROM approved_variants WHERE variant_id = ?', variantId);
}

export function pendingVariants(db, lead) {
  const region = leadRegion(db, lead.user_id);
  return db.all(`SELECT a.*, u.name AS created_by_name, v.procedure_id, v.version_no AS base_version_no FROM approved_variants a
                 JOIN users u ON u.user_id = a.created_by JOIN procedure_versions v ON v.version_id = a.base_version_id
                 WHERE a.status = 'submitted' ORDER BY a.variant_id`)
    .map((v) => ({ ...v, can_approve: v.region === region && v.created_by !== lead.user_id,
                   blocked_reason: v.region !== region ? `Applies to ${v.region}; you lead ${region}` : v.created_by === lead.user_id ? 'You created it' : null }));
}

export function requestWithdrawal(db, partnerUser, { procedure_id, reason }) {
  if (partnerUser.user_type !== 'partner') throw forbidden('PARTNER_ONLY', 'Only an approved partner can request withdrawal of its contribution');
  const owns = db.get(`SELECT count(*) AS n FROM sections s JOIN procedure_versions v ON v.version_id = s.version_id
                       WHERE v.procedure_id = ? AND s.owner_partner_id = ?`, procedure_id, partnerUser.partner_org_id).n;
  if (!owns) throw badRequest('NOTHING_TO_WITHDRAW', 'Your organisation owns no sections of this procedure');
  const request_id = newId('WDR');
  db.run('INSERT INTO withdrawal_requests (request_id, partner_org_id, procedure_id, requested_by, reason) VALUES (?,?,?,?,?)',
    request_id, partnerUser.partner_org_id, procedure_id, partnerUser.user_id, reason || null);
  logAudit(db, partnerUser.user_id, 'REQUEST_WITHDRAWAL', 'procedure', procedure_id, `${request_id}: ${reason || ''}`);
  notify(db, usersWithRole(db, 'knowledge_steward'), { type: 'PROCESS_WITHDRAWAL', task: true, title: `Withdrawal requested by ${partnerUser.partner_name || partnerUser.name}`,
    body: reason || '', entity_type: 'withdrawal', entity_id: request_id, link: '/publishing' });
  return db.get('SELECT * FROM withdrawal_requests WHERE request_id = ?', request_id);
}

/** every section owned by the partner across all versions, plus variants built on those versions. */
export function withdrawalScope(db, requestId) {
  const w = db.get('SELECT * FROM withdrawal_requests WHERE request_id = ?', requestId);
  if (!w) throw notFound('Withdrawal request');
  const sections = db.all(`SELECT s.section_id, s.title, s.is_withdrawn, v.version_id, v.version_no, v.status AS version_status
                           FROM sections s JOIN procedure_versions v ON v.version_id = s.version_id
                           WHERE v.procedure_id = ? AND s.owner_partner_id = ? ORDER BY v.version_no, s.seq`, w.procedure_id, w.partner_org_id);
  const versionIds = [...new Set(sections.map((s) => s.version_id))];
  const variants = versionIds.length ? db.all(`SELECT variant_id, title, base_version_id, status, needs_rework FROM approved_variants
                                               WHERE base_version_id IN (${versionIds.map(() => '?').join(',')})`, ...versionIds) : [];
  const activeWork = versionIds.length ? db.all(`SELECT i.inspection_id, i.project_id, p.name AS project_name FROM inspections i JOIN projects p ON p.project_id = i.project_id
                                                 WHERE i.status = 'in_progress' AND i.version_id IN (${versionIds.map(() => '?').join(',')})`, ...versionIds) : [];
  return { request: w, sections, variants, active_work: activeWork };
}

/** body: { effective_date?, disputed_section_ids?: [] } — disputed sections are paused and escalated; the rest proceed (E1). */
export function processWithdrawal(db, steward, requestId, body = {}) {
  const scope = withdrawalScope(db, requestId);
  const w = scope.request;
  if (w.status === 'processed') throw conflict('ALREADY_PROCESSED', 'Withdrawal already processed');
  const effective = body.effective_date || today();
  if (effective > today()) throw badRequest('FUTURE_DATE', 'Withdrawal takes effect on confirmation; future dates are not supported in this release');
  const disputed = (body.disputed_section_ids || []).filter((id) => scope.sections.some((s) => s.section_id === id));
  const toFreeze = scope.sections.filter((s) => !disputed.includes(s.section_id) && !s.is_withdrawn);
  return db.tx(() => {
    // Frozen, not deleted: completed records stay interpretable; new versions and new work cannot use them.
    toFreeze.forEach((s) => db.run('UPDATE sections SET is_withdrawn = 1 WHERE section_id = ?', s.section_id));
    db.run(`UPDATE withdrawal_requests SET status = 'processed', processed_by = ?, processed_at = datetime('now'), effective_date = ?,
            sections_frozen = ?, disputed_sections = ? WHERE request_id = ?`,
      steward.user_id, effective, toFreeze.length, disputed.join(',') || null, requestId);
    // variants and translations built on affected versions are flagged for the author to rework.
    const frozenVersions = new Set(toFreeze.map((s) => s.version_id));
    const variants = scope.variants.filter((v) => frozenVersions.has(v.base_version_id));
    variants.forEach((v) => {
      db.run("UPDATE approved_variants SET needs_rework = 1, rework_reason = ? WHERE variant_id = ?",
        `Contains material withdrawn by the partner (${requestId})`, v.variant_id);
      // active inspections following that variant keep it (it stays pinned) but are flagged for their PM
      db.run(`UPDATE inspections SET is_flagged = 1, flag_reason = ? WHERE variant_id = ? AND status = 'in_progress'`,
        `Variant ${v.variant_id} contains withdrawn partner material: evaluate a replacement`, v.variant_id);
    });
    // Step 6: notify the partner, the authors of current versions and the PMs of affected active work.
    const title = `Partner contribution withdrawn (${toFreeze.length} section(s))`;
    notify(db, [w.requested_by], { type: 'WITHDRAWAL_DONE', title, body: disputed.length ? `${disputed.length} disputed section(s) paused and escalated.` : '',
      entity_type: 'withdrawal', entity_id: requestId, link: `/resources/${w.procedure_id}` });
    const authors = db.all(`SELECT DISTINCT submitted_by AS u FROM procedure_versions WHERE procedure_id = ? AND status IN ('under_review','approved','published')`, w.procedure_id).map((r) => r.u);
    notify(db, [...authors, ...variants.map((v) => db.get('SELECT created_by FROM approved_variants WHERE variant_id = ?', v.variant_id).created_by)],
      { type: 'WITHDRAWAL_REWORK', task: true, title: `${title}: replace the withdrawn sections`, body: 'Current versions or variants contain withdrawn partner material.',
        entity_type: 'procedure', entity_id: w.procedure_id, link: `/resources/${w.procedure_id}` });
    notify(db, [...new Set(scope.active_work.map((a) => projectManagerOf(db, a.project_id)))], { type: 'WITHDRAWAL_AFFECTS_WORK',
      title: `${title}: active work affected`, body: scope.active_work.map((a) => `${a.inspection_id} (${a.project_name})`).join(', '),
      entity_type: 'procedure', entity_id: w.procedure_id, link: '/inspections' });
    closeTasks(db, 'PROCESS_WITHDRAWAL', requestId);
    logAudit(db, steward.user_id, 'WITHDRAW_PARTNER_CONTRIBUTION', 'procedure', w.procedure_id,
      `${requestId}: ${toFreeze.length} section(s) frozen, effective ${effective}; ${variants.length} variant(s) flagged${disputed.length ? `; disputed: ${disputed.join(', ')}` : ''}`);
    return db.get('SELECT * FROM withdrawal_requests WHERE request_id = ?', requestId);
  });
}

export function listWithdrawals(db) {
  return db.all(`SELECT w.*, p.name AS partner_name, u.name AS requested_by_name, r.title AS procedure_title FROM withdrawal_requests w
                 JOIN partner_organisations p ON p.partner_org_id = w.partner_org_id JOIN users u ON u.user_id = w.requested_by
                 JOIN resources r ON r.resource_id = w.procedure_id ORDER BY w.request_date DESC`);
}

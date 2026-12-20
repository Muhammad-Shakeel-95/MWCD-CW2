// Audit & Reporting component: Demonstrate Inspection Evidence, View Performance Dashboard
// (+ Prevent Inference of Client Activity).
import { notFound, forbidden, badRequest, today, sha256 } from '../../util.js';
import { auditFor, logAudit } from './service.js';
import { getVersion, getVariant } from '../knowledge/service.js';
import { checkCertification } from '../assignment/service.js';
import { projectAuthority, canInvestigate } from '../identity/service.js';
import { hasRole } from '../../auth.js';

/** Demonstrate Inspection Evidence: what was available, who authorised its use, was the engineer qualified at the time. */
export function inspectionEvidence(db, user, inspectionId) {
  const ins = db.get(`SELECT i.*, p.name AS project_name, p.client_id, c.organisation_name AS client_name, inst.name AS installation_name,
                        u.name AS engineer_name FROM inspections i JOIN projects p ON p.project_id = i.project_id
                      JOIN clients c ON c.client_id = p.client_id JOIN installations inst ON inst.installation_id = i.installation_id
                      JOIN users u ON u.user_id = i.engineer_id WHERE i.inspection_id = ?`, inspectionId);
  if (!ins) throw notFound('Inspection');
  // Security Staff investigate any project; Knowledge Stewards and the Project Manager only projects they are authorised for (UC-D5 precondition).
  const onProject = projectAuthority(db, user, ins.project_id).allowed;
  const allowed = canInvestigate(user) || (hasRole(user, 'knowledge_steward', 'project_manager') && onProject);
  if (!allowed) {
    if (hasRole(user, 'knowledge_steward', 'project_manager')) throw notFound('Inspection');
    throw forbidden('ROLE_REQUIRED', 'Evidence is available to Security Staff, Knowledge Stewards and the project manager');
  }

  const version = getVersion(db, ins.version_id);
  const v = ins.variant_id ? getVariant(db, ins.variant_id) : null;
  const variant = v && {
    variant_id: v.variant_id, title: v.title, language: v.language, region: v.region, local_modification: v.local_modification, body: v.body,
    content_hash: v.content_hash, hash_verified: v.hash_verified, adapts: `v${v.base_version_no}`, adapting_office: v.adapting_office_name,
    created_by: v.created_by_name, approved_by: v.approved_by_name, approval_date: v.approval_date,
    approved_when_inspection_began: !!v.approval_date && v.approval_date <= ins.start_date,
    applies_to_installation: v.installations.some((i) => i.installation_id === ins.installation_id),
    needs_rework: !!v.needs_rework, rework_reason: v.rework_reason,
  };
  const laterVersions = db.all(`SELECT version_id, version_no, status, published_at, is_correction FROM procedure_versions
                                WHERE procedure_id = ? AND version_no > ? ORDER BY version_no`, version.procedure_id, version.version_no);
  const publishedAtStart = !!version.published_at && version.published_at.slice(0, 10) <= ins.start_date;
  const packages = db.all(`SELECT g.*, u.name AS user_name FROM downloaded_guidance g JOIN users u ON u.user_id = g.user_id
                           WHERE g.inspection_id = ? ORDER BY g.download_date`, inspectionId);
  const decisions = db.all(`SELECT d.*, a.name AS authorised_by_name, r.name AS recorded_by_name FROM decisions d
                            LEFT JOIN users a ON a.user_id = d.authorised_by JOIN users r ON r.user_id = d.recorded_by
                            WHERE d.inspection_id = ? OR (d.project_id = ? AND d.version_id = ?) ORDER BY d.decision_date`,
    inspectionId, ins.project_id, ins.version_id)
    .map((d) => ({ ...d, valid_at_start: !d.is_temporary_exception
      || (!!d.authorised_by && d.decision_date.slice(0, 10) <= ins.start_date && d.expiry_date >= ins.start_date) }));
  const certification = checkCertification(db, ins.engineer_id, 'API 510', ins.start_date, ins.start_date);
  // the assignment and the client's approval, if the engineer was there on a specialist assignment
  const assignment = db.get(`SELECT a.assignment_id, a.status, a.client_approval, a.client_approved_at, cu.name AS client_approved_by
                             FROM assignments a JOIN specialist_requests r ON r.request_id = a.request_id LEFT JOIN users cu ON cu.user_id = a.client_approved_by
                             WHERE a.specialist_id = ? AND r.project_id = ? AND r.start_date <= ? AND r.end_date >= ?
                             ORDER BY a.created_at DESC`, ins.engineer_id, ins.project_id, ins.start_date, ins.start_date) || null;
  const clientListed = !!db.get('SELECT 1 AS ok FROM authorised_personnel WHERE client_id = ? AND user_id = ?', ins.client_id, ins.engineer_id);
  const records = db.all(`SELECT r.record_id, r.recorded_at, r.received_at, r.client_signature, r.signed_date, r.is_consolidated, r.has_conflict,
                            r.flag_reason, r.version_id, r.exception_ref, u.name AS recorded_by_name FROM inspection_records r JOIN users u ON u.user_id = r.recorded_by
                          WHERE r.inspection_id = ? ORDER BY r.received_at, r.rowid`, inspectionId)
    .map((r) => ({ ...r, submissions: db.all('SELECT submission_id, sent_date, received_at, resend_count FROM submissions WHERE record_id = ?', r.record_id) }));

  // missing evidence is stated, not omitted.
  const gaps = [];
  if (!packages.length) gaps.push('No record of the guidance package the engineer used offline');
  if (!decisions.some((d) => d.is_temporary_exception)) gaps.push('No temporary exception recorded in Nexus for this inspection; any exception agreed outside Nexus is not evidenced');
  if (!records.length) gaps.push('No inspection records submitted');
  if (!assignment) gaps.push('No specialist assignment: the engineer worked as a project member (client approval comes from the list of authorised personnel)');

  logAudit(db, user.user_id, 'EVIDENCE_ACCESSED', 'inspection', inspectionId, 'Demonstrate Inspection Evidence');
  return {
    generated_at: new Date().toISOString(),
    generated_by: user.name,
    inspection: ins,
    information_available: {
      version_id: version.version_id, version_no: version.version_no, title: version.title, content_hash: version.content_hash,
      hash_verified: version.hash_verified, published_at: version.published_at, published_when_inspection_began: publishedAtStart,
      redacted: !onProject,
      sections: version.sections.map((s) => ({ seq: s.seq, title: s.title,
        body: s.owner_type === 'client' && !onProject ? '[redacted: client-supplied content]' : s.body, owner_type: s.owner_type,
        owner: s.owner_partner_name || s.owner_client_name || 'Asterion', is_withdrawn: s.is_withdrawn, contributor: s.contributor_name })),
      approvals: version.approvals.map((a) => ({ reviewer: a.reviewer_name, outcome: a.outcome, date: a.approval_date,
        approved_exact_content: a.approved_content_hash === version.content_hash })),
      later_versions: laterVersions,
      downloaded_packages: packages,
      variant,
    },
    who_authorised: decisions,
    engineer_qualified: { engineer: ins.engineer_name, at: ins.start_date, ...certification, on_client_list: clientListed, assignment },
    records,
    gaps,
    audit_trail: auditFor(db, 'inspection', inspectionId),
  };
}

/** export with content hashes, so a later change to the report or the procedure would be detectable. */
export function exportEvidence(db, user, inspectionId) {
  const report = inspectionEvidence(db, user, inspectionId);
  const body = JSON.stringify(report, null, 2);
  logAudit(db, user.user_id, 'EVIDENCE_EXPORTED', 'inspection', inspectionId, `report sha256 ${sha256(body).slice(0, 16)}`);
  return { report, report_sha256: sha256(body), procedure_content_sha256: report.information_available.content_hash };
}

export const MIN_COUNT = 3;
export const REGIONS = ['All', 'Europe', 'Americas', 'Middle East', 'Asia-Pacific'];

const quarterOf = (d) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
function quarterRange(q) {
  const y = Number(q.slice(0, 4)), n = Number(q.slice(-1));
  const start = `${y}-${String((n - 1) * 3 + 1).padStart(2, '0')}-01`;
  const end = new Date(Date.UTC(y, n * 3, 0)).toISOString().slice(0, 10);
  return [start, end];
}
/** The fixed reporting periods: completed quarters only, most recent first (the current quarter is never shown). */
export function completedQuarters(count = 4) {
  const out = [];
  let q = quarterOf(today());
  for (let i = 0; i < count; i++) {
    let y = Number(q.slice(0, 4)), n = Number(q.slice(-1)) - 1;
    if (n === 0) { n = 4; y--; }
    q = `${y}-Q${n}`;
    out.push(q);
  }
  return out;
}
const suppress = (n) => (n < MIN_COUNT ? `<${MIN_COUNT}` : n);

function periodFigures(db, q, region) {
  const [from, to] = quarterRange(q);
  const offices = db.all('SELECT office_id, name, region FROM offices WHERE ? = \'All\' OR region = ? ORDER BY name', region, region);
  const rows = offices.map((o) => {
    // Reuse of this office's master procedures by other offices' (non-restricted) projects...
    const inspectionReuse = db.get(`SELECT count(*) AS n FROM inspections i JOIN projects p ON p.project_id = i.project_id
                          JOIN procedure_versions v ON v.version_id = i.version_id JOIN resources r ON r.resource_id = v.procedure_id
                          WHERE p.is_restricted = 0 AND r.owner_office = ? AND p.office_id <> ? AND i.start_date BETWEEN ? AND ?`,
      o.office_id, o.office_id, from, to).n;
    // ...plus variants/translations of its masters made by other offices (a variant counts as reuse of the master).
    const variantReuse = db.get(`SELECT count(*) AS n FROM approved_variants a JOIN procedure_versions v ON v.version_id = a.base_version_id
                                 JOIN resources r ON r.resource_id = v.procedure_id
                                 WHERE a.status = 'approved' AND r.owner_office = ? AND COALESCE(a.adapting_office,'') <> ? AND a.approval_date BETWEEN ? AND ?`,
      o.office_id, o.office_id, from, to).n;
    const own = db.get(`SELECT count(*) AS n FROM inspections i JOIN projects p ON p.project_id = i.project_id
                        WHERE p.is_restricted = 0 AND p.office_id = ? AND i.start_date BETWEEN ? AND ?`, o.office_id, from, to).n;
    const adaptations = db.get(`SELECT count(*) AS n FROM approved_variants WHERE adapting_office = ? AND status = 'approved'
                                AND approval_date BETWEEN ? AND ?`, o.office_id, from, to).n;
    const alloc = db.get(`SELECT count(*) AS n, avg(julianday(a.client_approved_at) - julianday(r.created_at)) AS days
                          FROM assignments a JOIN specialist_requests r ON r.request_id = a.request_id JOIN projects p ON p.project_id = r.project_id
                          WHERE p.is_restricted = 0 AND p.office_id = ? AND a.client_approval = 1 AND a.client_approved_at BETWEEN ? AND ?`,
      o.office_id, from, to + ' 23:59:59');
    return {
      office: o.name, region: o.region,
      inspections: suppress(own),
      reuse_of_master: suppress(inspectionReuse + variantReuse),
      adaptations: suppress(adaptations),
      allocations: suppress(alloc.n),
      avg_allocation_days: alloc.n >= MIN_COUNT ? Math.round(alloc.days * 10) / 10 : null,
    };
  });
  // a measure Nexus has no data source for is marked incomplete rather than shown as zero.
  const duplicates = db.get("SELECT count(*) AS n FROM audit_records WHERE action = 'LINK_IDENTIFIER' AND substr(timestamp,1,10) BETWEEN ? AND ?", from, to).n;
  return { period: q, from, to, offices: rows,
    duplicates_removed: { staff_identifiers_linked: suppress(duplicates), duplicate_resources_removed: 'incomplete', note: 'Duplicate resource removal is not yet recorded by Nexus' } };
}

/** query: { period?: one fixed period (default: all completed quarters), region?: one of REGIONS } */
export function dashboard(db, { period, region = 'All' } = {}) {
  const periods = completedQuarters();
  if (!REGIONS.includes(region)) throw badRequest('INVALID_REGION', `Region must be one of ${REGIONS.join(', ')}`);
  if (period && !periods.includes(period))
    throw badRequest('CUSTOM_PERIOD_REFUSED', `Only fixed reporting periods are available (${periods.join(', ')}); custom periods would allow inference by comparing totals`);
  return {
    rules: [
      `Counts below ${MIN_COUNT} are shown as "<${MIN_COUNT}"`,
      'Restricted projects are excluded',
      'No breakdown by client',
      'Only completed quarters are published (fixed reporting periods); custom periods are refused',
      'A variant or translation counts as reuse of the master (credited to the master office) plus an adaptation for the adapting office',
    ],
    available_periods: periods, regions: REGIONS, region,
    periods: (period ? [period] : periods).map((q) => periodFigures(db, q, region)),
  };
}

/** the export contains the same controlled figures. */
export function dashboardCsv(db, query) {
  const d = dashboard(db, query);
  const lines = ['period,office,region,inspections,reuse_of_master,adaptations,allocations,avg_allocation_days'];
  d.periods.forEach((p) => p.offices.forEach((o) =>
    lines.push([p.period, o.office, o.region, o.inspections, o.reuse_of_master, o.adaptations, o.allocations, o.avg_allocation_days ?? ''].join(','))));
  return lines.join('\n') + '\n';
}

// Field Inspection component: Download Guidance for Offline Use, Record Inspection Observations,
// Submit Inspection Record, Consolidate Inspection Record.
import { badRequest, conflict, forbidden, notFound, newId, fromDbError, today } from '../../util.js';
import { logAudit } from '../audit/service.js';
import { projectAuthority, requireProjectAuthority, canInvestigate } from '../identity/service.js';
import { getVersion, getVariant, applicableVariants } from '../knowledge/service.js';
import { notify, projectManagerOf, clientUsersOf, closeTasks } from '../notifications/service.js';
import { hasRole } from '../../auth.js';

export const flagInspection = (db, inspectionId, reason) =>
  db.run('UPDATE inspections SET is_flagged = 1, flag_reason = ? WHERE inspection_id = ?', reason, inspectionId);

/** Who may see an inspection: the project's client, people authorised on the project, or Security Staff. */
function canSeeInspection(db, user, ins) {
  if (user.user_type === 'client') return user.client_id === ins.client_id;
  return canInvestigate(user) || projectAuthority(db, user, ins.project_id).allowed;
}

export function listInspections(db, user) {
  const rows = db.all(`SELECT i.*, p.name AS project_name, p.client_id, p.is_restricted, inst.name AS installation_name, u.name AS engineer_name,
                         v.version_no, v.procedure_id, av.title AS variant_title, av.needs_rework AS variant_needs_rework,
                         (SELECT version_no FROM procedure_versions c WHERE c.procedure_id = v.procedure_id AND c.status = 'published') AS current_version_no,
                         (SELECT count(*) FROM inspection_records r WHERE r.inspection_id = i.inspection_id) AS record_count
                       FROM inspections i JOIN projects p ON p.project_id = i.project_id JOIN installations inst ON inst.installation_id = i.installation_id
                       JOIN users u ON u.user_id = i.engineer_id JOIN procedure_versions v ON v.version_id = i.version_id
                       LEFT JOIN approved_variants av ON av.variant_id = i.variant_id
                       WHERE i.status = 'in_progress' ORDER BY i.start_date DESC`);
  return rows.filter((r) => canSeeInspection(db, user, r));
}

export function getRecord(db, recordId) {
  const r = db.get(`SELECT r.*, u.name AS recorded_by_name FROM inspection_records r JOIN users u ON u.user_id = r.recorded_by WHERE r.record_id = ?`, recordId);
  if (!r) throw notFound('Inspection record');
  r.sources = db.all('SELECT source_record_id FROM record_sources WHERE consolidated_record_id = ?', recordId).map((s) => s.source_record_id);
  r.submissions = db.all('SELECT * FROM submissions WHERE record_id = ?', recordId);
  return r;
}

/** Record read through the API: only people who may see its inspection (gap: cross-client reads by ID). */
export function getRecordChecked(db, user, recordId) {
  const r = getRecord(db, recordId);
  const ins = db.get('SELECT i.*, p.client_id FROM inspections i JOIN projects p ON p.project_id = i.project_id WHERE i.inspection_id = ?', r.inspection_id);
  if (!canSeeInspection(db, user, ins)) throw notFound('Inspection record');
  return r;
}

export function getInspection(db, user, id) {
  const i = db.get(`SELECT i.*, p.name AS project_name, p.client_id, inst.name AS installation_name, inst.equipment_configuration,
                      u.name AS engineer_name FROM inspections i JOIN projects p ON p.project_id = i.project_id
                    JOIN installations inst ON inst.installation_id = i.installation_id JOIN users u ON u.user_id = i.engineer_id
                    WHERE i.inspection_id = ?`, id);
  if (!i || !canSeeInspection(db, user, i)) throw notFound('Inspection');
  i.version = getVersion(db, i.version_id);
  i.variant = i.variant_id ? getVariant(db, i.variant_id) : null;
  i.records = db.all('SELECT record_id FROM inspection_records WHERE inspection_id = ? ORDER BY received_at, rowid', id).map((r) => getRecord(db, r.record_id));
  i.packages = db.all('SELECT * FROM downloaded_guidance WHERE inspection_id = ? ORDER BY download_date', id);
  i.decisions = db.all(`SELECT d.*, u.name AS authorised_by_name FROM decisions d LEFT JOIN users u ON u.user_id = d.authorised_by
                        WHERE d.inspection_id = ? OR (d.project_id = ? AND d.authorised_by IS NOT NULL AND d.inspection_id IS NULL) ORDER BY d.decision_date`, id, i.project_id);
  return i;
}

/**
 * Guidance an inspection at this installation may follow: the current master, plus approved variants of that master which apply here
 * (a variant is current only where it applies; a variant of an older master must be re-adapted before new work uses it).
 */
export function guidanceOptions(db, installationId, procedureId = 'PROC-PRV') {
  const master = db.get("SELECT version_id, version_no, title FROM procedure_versions WHERE procedure_id = ? AND status = 'published'", procedureId);
  if (!master) throw conflict('NO_PUBLISHED_VERSION', 'The procedure has no published version');
  const variants = applicableVariants(db, installationId, procedureId).map((v) => ({
    variant_id: v.variant_id, title: v.title, language: v.language, region: v.region, base_version_id: v.base_version_id, base_version_no: v.base_version_no,
    local_modification: v.local_modification, usable: v.base_version_id === master.version_id,
    reason: v.base_version_id === master.version_id ? null : `Adapts v${v.base_version_no}; the master is now v${master.version_no}, so it must be re-adapted first`,
  }));
  return { master, variants, default_variant_id: variants.find((v) => v.usable)?.variant_id || null };
}

/** body.variant_id: omitted = use the applicable variant if there is one; 'master' = follow the master; or a specific variant ID. */
export function startInspection(db, engineer, { project_id, installation_id, procedure_id = 'PROC-PRV', variant_id }) {
  requireProjectAuthority(db, engineer, project_id);
  const inst = db.get('SELECT i.* FROM installations i JOIN projects p ON p.client_id = i.client_id WHERE i.installation_id = ? AND p.project_id = ?', installation_id, project_id);
  if (!inst) throw badRequest('INVALID_INSTALLATION', "Installation does not belong to the project's client");
  const opts = guidanceOptions(db, installation_id, procedure_id);
  let chosen = null;
  if (variant_id && variant_id !== 'master') {
    chosen = opts.variants.find((v) => v.variant_id === variant_id);
    if (!chosen) throw badRequest('VARIANT_NOT_APPLICABLE', `Variant ${variant_id} is not an approved variant for ${inst.name}`);
    if (!chosen.usable) throw conflict('VARIANT_OUTDATED', chosen.reason);
  } else if (variant_id !== 'master' && opts.default_variant_id) {
    chosen = opts.variants.find((v) => v.variant_id === opts.default_variant_id);
  }
  const id = newId('INS');
  db.run('INSERT INTO inspections (inspection_id, project_id, installation_id, version_id, variant_id, engineer_id, start_date) VALUES (?,?,?,?,?,?,?)',
    id, project_id, installation_id, opts.master.version_id, chosen?.variant_id || null, engineer.user_id, today());
  logAudit(db, engineer.user_id, 'START_INSPECTION', 'inspection', id,
    `Pinned to ${opts.master.version_id}${chosen ? `, following variant ${chosen.variant_id}` : ''}`);
  return getInspection(db, engineer, id);
}

/** the engineer marks the inspection complete. */
export function completeInspection(db, user, id) {
  const i = getInspection(db, user, id);
  if (i.engineer_id !== user.user_id && !(hasRole(user, 'project_manager') && projectAuthority(db, user, i.project_id).allowed))
    throw forbidden('NOT_YOUR_INSPECTION', 'Only the engineer or the project manager can complete this inspection');
  if (i.status === 'completed') throw conflict('ALREADY_COMPLETED', 'Inspection is already complete');
  if (i.records.length === 0) throw conflict('NO_RECORDS', 'Record observations before completing the inspection');
  if (i.records.some((r) => r.has_conflict) && i.flag_reason?.startsWith('Record conflict'))
    throw conflict('CONFLICT_UNRESOLVED', 'Consolidate the conflicting records first');
  db.run("UPDATE inspections SET status = 'completed', completed_at = ? WHERE inspection_id = ?", new Date().toISOString(), id);
  logAudit(db, user.user_id, 'COMPLETE_INSPECTION', 'inspection', id, `${i.records.length} record(s)`);
  return getInspection(db, user, id);
}

/** Download Guidance for Offline Use: refused while the engineer's assignment on the project is suspended. */
export function downloadGuidance(db, user, { inspection_id }) {
  const ins = getInspection(db, user, inspection_id);
  const suspended = db.get(`SELECT a.assignment_id FROM assignments a JOIN specialist_requests r ON r.request_id = a.request_id
                            WHERE a.specialist_id = ? AND r.project_id = ? AND a.status = 'suspended'`, user.user_id, ins.project_id);
  if (suspended) throw conflict('ASSIGNMENT_SUSPENDED', `Your assignment ${suspended.assignment_id} on this project is suspended`);
  const package_id = newId('PKG');
  db.run('INSERT INTO downloaded_guidance (package_id, user_id, version_id, inspection_id) VALUES (?,?,?,?)', package_id, user.user_id, ins.version_id, inspection_id);
  logAudit(db, user.user_id, 'DOWNLOAD_GUIDANCE', 'inspection', inspection_id, `Package ${package_id} = ${ins.version_id}`);
  return { package_id, inspection_id, downloaded_at: new Date().toISOString(), version: ins.version, variant: ins.variant, decisions: ins.decisions,
           latest_record_id: ins.records.at(-1)?.record_id || null };
}

/** DownloadedGuidance.checkForUpdates: what changed while the device was offline. */
export function checkForUpdates(db, user, packageId) {
  const pkg = db.get('SELECT * FROM downloaded_guidance WHERE package_id = ?', packageId);
  if (!pkg || pkg.user_id !== user.user_id) throw notFound('Guidance package');
  return { package_id: packageId, ...updatesFor(db, user, pkg.version_id, pkg.inspection_id) };
}

function updatesFor(db, user, versionId, inspectionId) {
  const pv = db.get('SELECT * FROM procedure_versions WHERE version_id = ?', versionId);
  const cur = db.get("SELECT * FROM procedure_versions WHERE procedure_id = ? AND status = 'published'", pv.procedure_id);
  const ins = inspectionId ? db.get('SELECT is_flagged, flag_reason FROM inspections WHERE inspection_id = ?', inspectionId) : null;
  const notices = [];
  if (cur && cur.version_id !== pv.version_id)
    notices.push({ type: cur.is_correction ? 'correction' : 'new_version', message: `Version ${cur.version_no} was published${cur.is_correction ? ' as a correction' : ''} after you downloaded version ${pv.version_no}${cur.is_mandatory ? ` (mandatory, adopt by ${cur.adoption_deadline})` : ''}` });
  const variant = inspectionId ? db.get(`SELECT a.variant_id, a.title, a.needs_rework, a.rework_reason FROM approved_variants a
                                         JOIN inspections i ON i.variant_id = a.variant_id WHERE i.inspection_id = ?`, inspectionId) : null;
  if (variant?.needs_rework) notices.push({ type: 'variant_needs_rework', message: `Variant "${variant.title}" needs rework: ${variant.rework_reason}` });
  db.all("SELECT assignment_id, suspension_reason FROM assignments WHERE specialist_id = ? AND status = 'suspended'", user.user_id)
    .forEach((s) => notices.push({ type: 'assignment_suspended', message: `Your assignment ${s.assignment_id} is suspended: ${s.suspension_reason}` }));
  if (ins?.is_flagged) notices.push({ type: 'inspection_flagged', message: ins.flag_reason });
  return { version_id: versionId, current_version_id: cur?.version_id, up_to_date: notices.length === 0, notices };
}

/**
 * body: { submission_id (generated on the device), inspection_id, based_on_record, observations, recorded_at, sent_date,
 *         client_signature? (client signatory captured on the device), version_id? (guidance used), exception_ref? (decision ID) }
 */
export function submitRecord(db, user, body) {
  const { submission_id, inspection_id, based_on_record, observations, recorded_at, sent_date, client_signature, exception_ref } = body;
  if (!submission_id || !inspection_id || !observations) throw badRequest('MISSING_FIELDS', 'submission_id, inspection_id and observations are required');
  return db.tx(() => {
    // Detect Duplicate Submission: a resend with the same ID is acknowledged, never stored twice.
    const existing = db.get('SELECT * FROM submissions WHERE submission_id = ?', submission_id);
    if (existing) {
      db.run('UPDATE submissions SET resend_count = resend_count + 1 WHERE submission_id = ?', submission_id);
      logAudit(db, user.user_id, 'DUPLICATE_SUBMISSION', 'inspection', inspection_id, `${submission_id} resent; already stored as ${existing.record_id}`);
      return { duplicate: true, submission: db.get('SELECT * FROM submissions WHERE submission_id = ?', submission_id), record: getRecord(db, existing.record_id) };
    }
    const ins = db.get('SELECT i.*, p.client_id, p.name AS project_name FROM inspections i JOIN projects p ON p.project_id = i.project_id WHERE i.inspection_id = ?', inspection_id);
    if (!ins) throw notFound('Inspection');
    const auth = projectAuthority(db, user, ins.project_id);
    if (!auth.allowed) throw forbidden('NO_PROJECT_AUTHORITY', 'You are not currently authorised for this project', auth.reasons);
    const usedVersion = body.version_id || ins.version_id;
    if (!db.get('SELECT 1 AS ok FROM procedure_versions WHERE version_id = ?', usedVersion)) throw badRequest('UNKNOWN_VERSION', `Version ${usedVersion} not found`);
    if (exception_ref) {
      const d = db.get('SELECT * FROM decisions WHERE decision_id = ?', exception_ref);
      if (!d || d.project_id !== ins.project_id || !d.is_temporary_exception || !d.authorised_by
          || (d.inspection_id && d.inspection_id !== inspection_id))
        throw badRequest('INVALID_EXCEPTION', 'The exception reference must be an authorised temporary exception of this project and inspection');
    }

    const flags = [];
    const pm = projectManagerOf(db, ins.project_id);
    // an offline record can arrive after completion: kept, but flagged for the project manager
    if (ins.status === 'completed') flags.push(`Received after the inspection was completed (${ins.completed_at || 'date unknown'})`);
    // Flag Record Conflict: someone else stored a newer record since the one this was based on.
    const latest = db.get('SELECT record_id FROM inspection_records WHERE inspection_id = ? ORDER BY received_at DESC, rowid DESC LIMIT 1', inspection_id);
    const hasConflict = !!latest && latest.record_id !== (based_on_record || null);
    if (hasConflict) flags.push(`Conflicts with ${latest.record_id} (submitted while this was offline)`);
    // performed during suspension
    const susp = db.get("SELECT assignment_id FROM assignments WHERE specialist_id = ? AND status = 'suspended'", user.user_id);
    if (susp) flags.push(`Performed during suspension of assignment ${susp.assignment_id}`);
    // UC-C2 E1 / C3 7a: guidance older than the current published version
    const cur = db.get(`SELECT c.version_id FROM procedure_versions c JOIN procedure_versions v ON v.procedure_id = c.procedure_id
                        WHERE v.version_id = ? AND c.status = 'published'`, usedVersion);
    if (cur && cur.version_id !== usedVersion) flags.push('Possibly superseded guidance: a newer version was published');
    const variant = ins.variant_id ? db.get('SELECT title, needs_rework FROM approved_variants WHERE variant_id = ?', ins.variant_id) : null;
    if (variant?.needs_rework) flags.push(`Followed variant "${variant.title}", which contains withdrawn partner material`);
    if (exception_ref) {
      const d = db.get('SELECT expiry_date FROM decisions WHERE decision_id = ?', exception_ref);
      if (d.expiry_date < (recorded_at || today()).slice(0, 10)) flags.push(`Exception ${exception_ref} had expired (${d.expiry_date})`);
    }

    const record_id = newId('REC');
    const rec = { recorded_at: recorded_at || new Date().toISOString(), observations };
    const signed = client_signature
      ? JSON.stringify({ record_id, inspection_id, observations, recorded_at: rec.recorded_at, recorded_by: user.name, version_id: usedVersion,
          variant_id: ins.variant_id || null, signed_by: client_signature })
      : null;
    db.run(`INSERT INTO inspection_records (record_id, inspection_id, recorded_by, based_on_record, observations, recorded_at,
              client_signature, signed_date, signed_copy, has_conflict, flag_reason, version_id, exception_ref) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      record_id, inspection_id, user.user_id, based_on_record || null, observations, rec.recorded_at,
      client_signature || null, client_signature ? rec.recorded_at : null, signed, hasConflict ? 1 : 0, flags.join('; ') || null, usedVersion, exception_ref || null);
    db.run('INSERT INTO submissions (submission_id, record_id, sent_by, sent_date) VALUES (?,?,?,?)',
      submission_id, record_id, user.user_id, sent_date || new Date().toISOString());
    if (hasConflict) {
      flagInspection(db, inspection_id, 'Record conflict: consolidation required');
      notify(db, [pm], { type: 'CONSOLIDATE_RECORD', task: true, title: `Conflict: consolidation required (${ins.project_name})`,
        body: `${user.name}'s ${record_id} conflicts with ${latest.record_id}.`, entity_type: 'inspection', entity_id: inspection_id, link: `/inspections/${inspection_id}` });
    }
    const other = flags.filter((f) => !f.startsWith('Conflicts'));
    if (other.length) notify(db, [pm], { type: 'RECORD_FLAGGED', title: `Record ${record_id} flagged`, body: other.join('; '),
      entity_type: 'inspection', entity_id: inspection_id, link: `/inspections/${inspection_id}` });
    logAudit(db, user.user_id, 'SUBMIT_RECORD', 'inspection', inspection_id, `${record_id} via ${submission_id} (version ${usedVersion})${client_signature ? ' (client-signed)' : ''}${exception_ref ? ` under ${exception_ref}` : ''}${flags.length ? ' FLAGS: ' + flags.join('; ') : ''}`);
    return { duplicate: false, submission: db.get('SELECT * FROM submissions WHERE submission_id = ?', submission_id), record: getRecord(db, record_id), flags,
             updates: updatesFor(db, user, usedVersion, inspection_id) };
  });
}

/** Check Submission Status: did an earlier submission arrive? */
export function submissionStatus(db, user, submissionId) {
  const s = db.get('SELECT * FROM submissions WHERE submission_id = ?', submissionId);
  if (!s || (s.sent_by !== user.user_id && !canInvestigate(user))) return { submission_id: submissionId, received: false };
  return { submission_id: submissionId, received: true, record_id: s.record_id, received_at: s.received_at, resend_count: s.resend_count };
}

export function signRecord(db, client, recordId, { signatory }) {
  const r = getRecord(db, recordId);
  const ins = db.get('SELECT i.*, p.client_id FROM inspections i JOIN projects p ON p.project_id = i.project_id WHERE i.inspection_id = ?', r.inspection_id);
  if (client.user_type !== 'client' || client.client_id !== ins.client_id) throw forbidden('OWN_CLIENT_ONLY', 'Only the client of this project can sign');
  if (r.signed_copy) throw conflict('ALREADY_SIGNED', 'This record is already signed; the signed copy cannot change');
  const name = signatory || client.name;
  const now = new Date().toISOString();
  const snapshot = JSON.stringify({ record_id: r.record_id, inspection_id: r.inspection_id, observations: r.observations,
    recorded_at: r.recorded_at, recorded_by: r.recorded_by_name, version_id: r.version_id, signed_by: name, signed_at: now });
  db.run('UPDATE inspection_records SET client_signature = ?, signed_date = ?, signed_copy = ? WHERE record_id = ?', name, now, snapshot, recordId);
  closeTasks(db, 'SIGN_RECORD', recordId);
  logAudit(db, client.user_id, 'CLIENT_SIGN_RECORD', 'inspection', r.inspection_id, `${recordId} signed by ${name}`);
  return getRecord(db, recordId);
}

/** Tries to change a record; used to prove the signed copy is immutable (DB trigger). */
export function amendRecord(db, user, recordId, { observations }) {
  const r = getRecordChecked(db, user, recordId);
  if (r.recorded_by !== user.user_id) throw forbidden('NOT_AUTHOR', 'Only the engineer who recorded it can amend an unsigned record');
  try {
    db.run('UPDATE inspection_records SET observations = ? WHERE record_id = ?', observations, recordId);
  } catch (e) {
    throw fromDbError(e);
  }
  logAudit(db, user.user_id, 'AMEND_RECORD', 'inspection', r.inspection_id, recordId);
  return getRecord(db, recordId);
}

/**
 * body: { inspection_id, source_record_ids (2+), observations, reason, resolved = true, request_client_signature = false }
 * resolved=false keeps the record in Conflict and asks the engineers for clarification (3a).
 */
export function consolidate(db, pm, body) {
  const { inspection_id, source_record_ids, observations, reason } = body;
  const resolved = body.resolved !== false;
  if (!inspection_id || !Array.isArray(source_record_ids) || source_record_ids.length < 2 || !observations)
    throw badRequest('MISSING_FIELDS', 'inspection_id, at least two source_record_ids and observations are required');
  if (!reason) throw badRequest('REASON_REQUIRED', 'Record the reasons for the merged findings');
  const ins = db.get('SELECT i.*, p.name AS project_name FROM inspections i JOIN projects p ON p.project_id = i.project_id WHERE i.inspection_id = ?', inspection_id);
  if (!ins) throw notFound('Inspection');
  const a = projectAuthority(db, pm, ins.project_id);
  if (!a.allowed) throw forbidden('NO_PROJECT_AUTHORITY', 'You have no access to this restricted project: pass the consolidation to a project manager who has access', a.reasons);
  const sources = source_record_ids.map((s) => {
    const r = db.get('SELECT inspection_id, recorded_by FROM inspection_records WHERE record_id = ?', s);
    if (!r || r.inspection_id !== inspection_id) throw badRequest('INVALID_SOURCE', `Record ${s} does not belong to this inspection`);
    return r;
  });
  return db.tx(() => {
    const record_id = newId('REC');
    db.run(`INSERT INTO inspection_records (record_id, inspection_id, recorded_by, observations, recorded_at, is_consolidated, consolidation_reason, version_id, has_conflict, flag_reason)
            VALUES (?,?,?,?,?,1,?,?,?,?)`, record_id, inspection_id, pm.user_id, observations, new Date().toISOString(), reason, ins.version_id,
      resolved ? 0 : 1, resolved ? null : 'Conflict: clarification requested from the engineers');
    source_record_ids.forEach((s) => db.run('INSERT INTO record_sources (consolidated_record_id, source_record_id) VALUES (?,?)', record_id, s));
    const engineers = [...new Set(sources.map((s) => s.recorded_by))];
    if (resolved) {
      db.run("UPDATE inspections SET is_flagged = 0, flag_reason = NULL WHERE inspection_id = ? AND flag_reason LIKE 'Record conflict%'", inspection_id);
      closeTasks(db, 'CONSOLIDATE_RECORD', inspection_id);
      notify(db, [...engineers, ...clientUsersOf(db, ins.project_id)], { type: 'RECORD_CONSOLIDATED', title: `Consolidated record ${record_id} (${ins.project_name})`,
        body: `Merges ${source_record_ids.join(', ')}. Signed copies are unchanged.`, entity_type: 'inspection', entity_id: inspection_id, link: `/inspections/${inspection_id}`, exclude: pm.user_id });
      if (body.request_client_signature)
        notify(db, clientUsersOf(db, ins.project_id), { type: 'SIGN_RECORD', task: true, title: `Please sign consolidated record ${record_id}`,
          body: 'Your original signed copy remains unchanged.', entity_type: 'record', entity_id: record_id, link: '/client' });
    } else {
      flagInspection(db, inspection_id, 'Record conflict: clarification requested');
      notify(db, engineers, { type: 'CLARIFY_FINDINGS', task: true, title: `Clarify findings on ${ins.project_name}`,
        body: `${pm.name}: ${reason}`, entity_type: 'inspection', entity_id: inspection_id, link: `/inspections/${inspection_id}`, exclude: pm.user_id });
    }
    logAudit(db, pm.user_id, 'CONSOLIDATE_RECORD', 'inspection', inspection_id, `${record_id} from ${source_record_ids.join(', ')}; ${resolved ? 'resolved' : 'clarification requested'}; reason: ${reason}`);
    return getRecord(db, record_id);
  });
}

export function unsignedForClient(db, client) {
  return db.all(`SELECT r.record_id, r.inspection_id, r.observations, r.recorded_at, r.is_consolidated, u.name AS recorded_by_name, p.name AS project_name
                 FROM inspection_records r JOIN inspections i ON i.inspection_id = r.inspection_id JOIN projects p ON p.project_id = i.project_id
                 JOIN users u ON u.user_id = r.recorded_by
                 WHERE r.signed_copy IS NULL AND p.client_id = ? ORDER BY r.recorded_at DESC`, client.client_id);
}

// Specialist Assignment component.
// Use cases: Request Specialist Assistance (<<include>> Check Specialist Suitability, <<extend>> Extend Existing Booking),
// Approve Proposed Specialist, Replace Specialist, Suspend Assignment.
import { badRequest, conflict, forbidden, notFound, newId, datesBetween, fromDbError, today } from '../../util.js';
import { logAudit } from '../audit/service.js';
import { getUser, projectAuthority, requireProjectAuthority, currentAuthority, canInvestigate, isAuthorisedByClient } from '../identity/service.js';
import { notify, projectManagerOf, clientUsersOf, closeTasks } from '../notifications/service.js';

const DEFAULT_CERT = 'API 510';
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export function getRequest(db, requestId) {
  const r = db.get(`SELECT r.*, p.name AS project_name, p.client_id, p.office_id, u.name AS requested_by_name
                    FROM specialist_requests r JOIN projects p ON p.project_id = r.project_id JOIN users u ON u.user_id = r.requested_by
                    WHERE r.request_id = ?`, requestId);
  if (!r) throw notFound('Specialist request');
  return r;
}

export function createRequest(db, pm, body) {
  const { project_id, required_expertise, required_certification, is_urgent, start_date, end_date, start_time, end_time } = body;
  if (!project_id || !required_expertise || !start_date || !end_date || !start_time || !end_time)
    throw badRequest('MISSING_FIELDS', 'project, expertise, dates and part-day times are required');
  if (end_date < start_date) throw badRequest('INVALID_DATES', 'End date is before start date');
  if (end_time <= start_time) throw badRequest('INVALID_TIMES', 'End time must be after start time');
  requireProjectAuthority(db, pm, project_id);
  const request_id = newId('REQ');
  db.run(`INSERT INTO specialist_requests (request_id, project_id, requested_by, required_expertise, required_certification, is_urgent,
            start_date, end_date, start_time, end_time) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    request_id, project_id, pm.user_id, required_expertise, required_certification || DEFAULT_CERT, is_urgent ? 1 : 0,
    start_date, end_date, start_time, end_time);
  logAudit(db, pm.user_id, 'REQUEST_SPECIALIST', 'project', project_id, `${request_id} ${required_expertise} ${start_date}..${end_date} ${start_time}-${end_time}${is_urgent ? ' URGENT' : ''}`);
  return getRequest(db, request_id);
}

/** Check Experience (+ Protect Confidential Client Relationship): project history is generalised for restricted projects. */
export function checkExperience(db, viewer, request, cand) {
  const want = request.required_expertise.toLowerCase();
  const has = (cand.expertise || '').toLowerCase().includes(want);
  const rows = db.all(`SELECT p.project_id, p.name, p.is_restricted, c.organisation_name AS client_name,
                         (SELECT count(*) FROM inspections i WHERE i.project_id = p.project_id AND i.engineer_id = ?) AS inspections
                       FROM project_members m JOIN projects p ON p.project_id = m.project_id JOIN clients c ON c.client_id = p.client_id
                       WHERE m.user_id = ? ORDER BY p.project_id`, cand.user_id, cand.user_id);
  const history = rows.map((p) => {
    const visible = !p.is_restricted || projectAuthority(db, viewer, p.project_id).allowed;
    return visible
      ? { project: p.name, client: p.client_name, inspections: p.inspections }
      : { project: 'Restricted project', client: 'confidential client', inspections: p.inspections, generalised: true };
  });
  return { pass: has, detail: has ? `Expertise: ${cand.expertise}` : `No ${request.required_expertise} expertise recorded`, history };
}

/** Check Current Certification: must be valid for the WHOLE assignment period (Human Resources System data). */
export function checkCertification(db, userId, name, from, to) {
  const certs = db.all('SELECT * FROM certifications WHERE user_id = ? AND name LIKE ? ORDER BY expiry_date DESC', userId, `%${name}%`);
  if (certs.length === 0) return { pass: false, detail: `No ${name} certification on record` };
  const ok = certs.find((c) => c.issue_date <= from && c.expiry_date >= to);
  if (ok) return { pass: true, detail: `${ok.name} valid ${ok.issue_date} to ${ok.expiry_date}`, certification_id: ok.certification_id };
  const c = certs[0];
  if (c.expiry_date < from) return { pass: false, detail: `${c.name} expired on ${c.expiry_date}` };
  return { pass: false, detail: `${c.name} expires on ${c.expiry_date}, before the assignment ends (${to})` };
}

/** Confirmed reservations of other assignments that overlap the part-day slot on one day. */
function dayConflicts(db, userId, d, request) {
  return db.all(`SELECT r.*, o.name AS office_name FROM reservations r JOIN offices o ON o.office_id = r.office_id
          WHERE r.specialist_id = ? AND r.date = ? AND r.status = 'confirmed' AND r.start_time < ? AND ? < r.end_time
            AND r.assignment_id NOT IN (SELECT assignment_id FROM assignments WHERE request_id = ?)`,
    userId, d, request.end_time, request.start_time, request.request_id ?? '')
    .map((r) => `${d} ${r.start_time}-${r.end_time} (${r.office_name} booking)`);
}

/**
 * Check Availability: availability is read from reservations; no confirmed reservation may overlap any requested slot.
 * When the specialist is free for only some slots, their next free day is shown.
 */
export function checkAvailability(db, userId, request) {
  const conflicts = datesBetween(request.start_date, request.end_date).flatMap((d) => dayConflicts(db, userId, d, request));
  // next start date from which every day of the requested span is free
  const span = datesBetween(request.start_date, request.end_date).length;
  let next_available = null;
  for (let i = 0, d = request.start_date; conflicts.length && i < 60; i++, d = addDays(d, 1)) {
    let free = true;
    for (let k = 0; k < span && free; k++) free = dayConflicts(db, userId, addDays(d, k), request).length === 0;
    if (free) { next_available = d; break; }
  }
  return { pass: conflicts.length === 0, conflicts, next_available,
    detail: conflicts.length ? `Booked: ${conflicts.join('; ')}${next_available ? `; next free ${next_available} ${request.start_time}-${request.end_time}` : ''}` : 'Free for every requested slot' };
}

/** Check Client Acceptance, stage 1: on the client's list of authorised personnel (stage 2 = client approval). */
export function checkClientAcceptance(db, clientId, userId) {
  const ok = isAuthorisedByClient(db, userId, clientId);
  return { pass: !!ok, detail: ok ? "On the client's list of authorised personnel" : "Not on the client's list of authorised personnel" };
}

export function checkSpecialistSuitability(db, viewer, request, candidateId) {
  const cand = getUser(db, candidateId);
  if (!cand) throw notFound('Specialist');
  const checks = {
    experience: checkExperience(db, viewer, request, cand),
    certification: checkCertification(db, cand.user_id, request.required_certification || DEFAULT_CERT, request.start_date, request.end_date),
    availability: checkAvailability(db, cand.user_id, request),
    client_acceptance: checkClientAcceptance(db, request.client_id, cand.user_id),
  };
  const authority = currentAuthority(db, cand);
  const suitable = authority.allowed && Object.values(checks).every((c) => c.pass);
  return { user_id: cand.user_id, name: cand.name, office: cand.office_name || cand.partner_name, expertise: cand.expertise,
           authority, checks, suitable };
}

export function candidates(db, viewer, requestId) {
  const request = getRequest(db, requestId);
  requireProjectAuthority(db, viewer, request.project_id);
  const specialists = db.all("SELECT DISTINCT user_id FROM user_roles WHERE role = 'specialist'");
  return {
    request,
    candidates: specialists.map((s) => checkSpecialistSuitability(db, viewer, request, s.user_id))
      .sort((a, b) => (b.suitable - a.suitable) || a.name.localeCompare(b.name)),
  };
}

function reserve(db, assignmentId, specialistId, officeId, request) {
  for (const d of datesBetween(request.start_date, request.end_date)) {
    try {
      db.run(`INSERT INTO reservations (reservation_id, assignment_id, specialist_id, office_id, date, start_time, end_time)
              VALUES (?,?,?,?,?,?,?)`, newId('RSV'), assignmentId, specialistId, officeId, d, request.start_time, request.end_time);
    } catch (e) {
      throw fromDbError(e);
    }
  }
}

export function proposeAssignment(db, pm, requestId, specialistId) {
  const request = getRequest(db, requestId);
  requireProjectAuthority(db, pm, request.project_id);
  if (request.status !== 'open') throw conflict('REQUEST_NOT_OPEN', `Request is ${request.status}`);
  const s = checkSpecialistSuitability(db, pm, request, specialistId);
  if (!s.suitable) throw conflict('NOT_SUITABLE', `${s.name} is not suitable`, s);
  return db.tx(() => {
    const assignment_id = newId('ASG');
    db.run('INSERT INTO assignments (assignment_id, request_id, specialist_id) VALUES (?,?,?)', assignment_id, requestId, specialistId);
    reserve(db, assignment_id, specialistId, request.office_id, request);
    db.run("UPDATE specialist_requests SET status = 'assigned' WHERE request_id = ?", requestId);
    logAudit(db, pm.user_id, 'PROPOSE_SPECIALIST', 'assignment', assignment_id, `${specialistId} for ${requestId}; time reserved`);
    // formal approval request to the Client
    notify(db, clientUsersOf(db, request.project_id), { type: 'APPROVE_SPECIALIST', task: true, title: `Approve ${s.name} for ${request.project_name}`,
      body: `${request.required_expertise}, ${request.start_date} to ${request.end_date}, ${request.start_time}-${request.end_time}`,
      entity_type: 'assignment', entity_id: assignment_id, link: '/client' });
    return getAssignment(db, assignment_id);
  });
}

export function getAssignment(db, id) {
  const a = db.get(`SELECT a.*, u.name AS specialist_name, r.project_id, r.required_expertise, r.start_date, r.end_date, r.start_time, r.end_time,
                       r.is_urgent, p.name AS project_name, p.client_id, ca.name AS client_approved_by_name
                    FROM assignments a JOIN users u ON u.user_id = a.specialist_id JOIN specialist_requests r ON r.request_id = a.request_id
                    JOIN projects p ON p.project_id = r.project_id LEFT JOIN users ca ON ca.user_id = a.client_approved_by
                    WHERE a.assignment_id = ?`, id);
  if (!a) throw notFound('Assignment');
  a.reservations = db.all('SELECT * FROM reservations WHERE assignment_id = ? ORDER BY date, start_time', id);
  return a;
}

/** Read through the API: the specialist, the project's client, people authorised on the project, or Security Staff. */
export function getAssignmentChecked(db, user, id) {
  const a = getAssignment(db, id);
  const ok = a.specialist_id === user.user_id || canInvestigate(user)
    || (user.user_type === 'client' ? user.client_id === a.client_id : projectAuthority(db, user, a.project_id).allowed);
  if (!ok) throw notFound('Assignment');
  return a;
}

/** Extend Existing Booking: adds part-day slots to a live assignment. An overlapping confirmed slot is refused (4a). */
export function extendExistingBooking(db, pm, assignmentId, { slots }) {
  const a = getAssignment(db, assignmentId);
  requireProjectAuthority(db, pm, a.project_id);
  if (!['proposed', 'confirmed'].includes(a.status)) throw conflict('CANNOT_EXTEND', `Assignment is ${a.status}`);
  if (!Array.isArray(slots) || !slots.length || slots.some((s) => !s.date || !s.start_time || !s.end_time || s.end_time <= s.start_time))
    throw badRequest('INVALID_SLOTS', 'Give at least one slot with a date and a start time before the end time');
  const officeId = db.get('SELECT office_id FROM projects WHERE project_id = ?', a.project_id).office_id;
  db.tx(() => slots.forEach((s) => {
    try {
      db.run(`INSERT INTO reservations (reservation_id, assignment_id, specialist_id, office_id, date, start_time, end_time) VALUES (?,?,?,?,?,?,?)`,
        newId('RSV'), assignmentId, a.specialist_id, officeId, s.date, s.start_time, s.end_time);
    } catch (e) {
      throw fromDbError(e);
    }
  }));
  logAudit(db, pm.user_id, 'EXTEND_BOOKING', 'assignment', assignmentId, slots.map((s) => `${s.date} ${s.start_time}-${s.end_time}`).join(', '));
  notify(db, [a.specialist_id], { type: 'BOOKING_EXTENDED', title: `Booking extended: ${a.project_name}`,
    body: slots.map((s) => `${s.date} ${s.start_time}-${s.end_time}`).join(', '), entity_type: 'assignment', entity_id: assignmentId, link: '/my-schedule' });
  return getAssignment(db, assignmentId);
}

// Travel & Access Permissions System (simulated).
function issueTravelAndAccess(db, assignmentId) {
  db.run('UPDATE assignments SET travel_arrangement_ref = ?, access_permission_ref = ? WHERE assignment_id = ?', newId('TRV'), newId('ACC'), assignmentId);
}

/** Approve Proposed Specialist. A rejection needs a reason (2a); the hold on the time is released. */
export function clientDecision(db, client, assignmentId, { approve, reason }) {
  const a = getAssignment(db, assignmentId);
  if (client.user_type !== 'client' || client.client_id !== a.client_id) throw forbidden('OWN_CLIENT_ONLY', 'Only the project\'s client can approve its specialists');
  if (a.status !== 'proposed') throw conflict('NOT_PROPOSED', `Assignment is ${a.status}`);
  if (!approve && !reason?.trim()) throw badRequest('REASON_REQUIRED', 'Give a reason for rejecting the specialist');
  const pm = projectManagerOf(db, a.project_id);
  return db.tx(() => {
    closeTasks(db, 'APPROVE_SPECIALIST', assignmentId);
    if (approve) {
      db.run(`UPDATE assignments SET status = 'confirmed', client_approval = 1, client_approved_by = ?, client_approved_at = datetime('now')
              WHERE assignment_id = ?`, client.user_id, assignmentId);
      issueTravelAndAccess(db, assignmentId);
      let revoked = [];
      if (a.replaces_assignment_id) {
        // only now is the original specialist released and their travel and access revoked.
        const old = getAssignment(db, a.replaces_assignment_id);
        db.run("UPDATE assignments SET status = 'replaced' WHERE assignment_id = ?", old.assignment_id);
        db.run("UPDATE reservations SET status = 'cancelled' WHERE assignment_id = ?", old.assignment_id);
        closeTasks(db, 'APPROVE_SPECIALIST', old.assignment_id, 'not_applicable');   // the original may still have been awaiting approval
        revoked = [old.travel_arrangement_ref, old.access_permission_ref].filter(Boolean);
        logAudit(db, client.user_id, 'REPLACEMENT_CONFIRMED', 'assignment', old.assignment_id,
          `replaced by ${assignmentId}; original time released; revoked ${revoked.join(', ') || 'nothing'}`);
        notify(db, [old.specialist_id], { type: 'ASSIGNMENT_RELEASED', title: `You have been replaced on ${a.project_name}`,
          body: `Your reserved time is released; travel and access permissions ${revoked.join(', ') || ''} are revoked.`, entity_type: 'assignment', entity_id: old.assignment_id, link: '/my-schedule' });
      }
      logAudit(db, client.user_id, 'CLIENT_APPROVE_SPECIALIST', 'assignment', assignmentId, 'approved; travel and access issued');
      notify(db, [pm], { type: 'SPECIALIST_APPROVED', title: `${client.client_name || 'Client'} approved ${a.specialist_name}`,
        body: revoked.length ? `Original specialist released; revoked ${revoked.join(', ')}` : '', entity_type: 'assignment', entity_id: assignmentId, link: `/specialist-requests/${a.request_id}` });
      notify(db, [a.specialist_id], { type: 'ASSIGNMENT_CONFIRMED', title: `Assignment confirmed: ${a.project_name}`,
        body: `${a.start_date} to ${a.end_date}, ${a.start_time}-${a.end_time}`, entity_type: 'assignment', entity_id: assignmentId, link: '/my-schedule' });
    } else {
      db.run("UPDATE assignments SET status = 'rejected' WHERE assignment_id = ?", assignmentId);
      db.run("UPDATE reservations SET status = 'cancelled' WHERE assignment_id = ?", assignmentId);
      // if this was a replacement, the original specialist stays assigned; otherwise the request reopens.
      if (!a.replaces_assignment_id) db.run("UPDATE specialist_requests SET status = 'open' WHERE request_id = ?", a.request_id);
      logAudit(db, client.user_id, 'CLIENT_REJECT_SPECIALIST', 'assignment', assignmentId, `rejected: ${reason}; reservations released`);
      notify(db, [pm], { type: 'SPECIALIST_REJECTED', task: true, title: `${client.client_name || 'Client'} rejected ${a.specialist_name}`,
        body: `Reason: ${reason}. ${a.replaces_assignment_id ? 'The original specialist stays assigned. Choose another replacement.' : 'Choose another specialist.'}`,
        entity_type: 'specialist_request', entity_id: a.request_id, link: `/specialist-requests/${a.request_id}` });
    }
    return getAssignment(db, assignmentId);
  });
}

/** Proposes a replacement; the original stays assigned until the client approves it (B3 step 7, 7a). */
export function replaceSpecialist(db, pm, assignmentId, { specialist_id, reason }) {
  const old = getAssignment(db, assignmentId);
  requireProjectAuthority(db, pm, old.project_id);
  if (!['proposed', 'confirmed', 'suspended'].includes(old.status)) throw conflict('CANNOT_REPLACE', `Assignment is ${old.status}`);
  if (!reason) throw badRequest('REASON_REQUIRED', 'Enter the reason for the replacement');
  const pending = db.get("SELECT assignment_id FROM assignments WHERE replaces_assignment_id = ? AND status = 'proposed'", assignmentId);
  if (pending) throw conflict('REPLACEMENT_PENDING', `Replacement ${pending.assignment_id} is already waiting for client approval`);
  const request = getRequest(db, old.request_id);
  const s = checkSpecialistSuitability(db, pm, request, specialist_id);
  if (!s.suitable) throw conflict('NOT_SUITABLE', `${s.name} is not suitable`, s);
  return db.tx(() => {
    const newIdA = newId('ASG');
    // The client's earlier approval does not carry over: the replacement starts as 'proposed' and needs a new approval.
    db.run('INSERT INTO assignments (assignment_id, request_id, specialist_id, replaces_assignment_id) VALUES (?,?,?,?)',
      newIdA, old.request_id, specialist_id, assignmentId);
    reserve(db, newIdA, specialist_id, request.office_id, request);
    logAudit(db, pm.user_id, 'REPLACE_SPECIALIST', 'assignment', assignmentId,
      `replacement ${newIdA} (${specialist_id}) proposed; client approval required; reason: ${reason}`);
    notify(db, clientUsersOf(db, old.project_id), { type: 'APPROVE_SPECIALIST', task: true,
      title: `Approve replacement ${s.name} for ${old.project_name}`, body: `Replaces ${old.specialist_name}. Your earlier approval does not apply. Reason: ${reason}`,
      entity_type: 'assignment', entity_id: newIdA, link: '/client' });
    return { original: getAssignment(db, assignmentId), assignment: getAssignment(db, newIdA) };
  });
}

/** Suspend Assignment, with a current-certification check; reinstated if the certification is valid. */
export function suspendAssignment(db, pm, assignmentId, { reason }) {
  const a = getAssignment(db, assignmentId);
  requireProjectAuthority(db, pm, a.project_id);
  if (!['proposed', 'confirmed'].includes(a.status)) throw conflict('CANNOT_SUSPEND', `Assignment is ${a.status}`);
  const cert = checkCertification(db, a.specialist_id, DEFAULT_CERT, a.start_date < today() ? today() : a.start_date, a.end_date);
  db.run("UPDATE assignments SET status = 'suspended', suspension_reason = ? WHERE assignment_id = ?",
    `${reason || 'Pending certification check'} | certification: ${cert.detail}`, assignmentId);
  logAudit(db, pm.user_id, 'SUSPEND_ASSIGNMENT', 'assignment', assignmentId, `${reason || 'pending certification check'}; ${cert.detail}`);
  notify(db, [a.specialist_id], { type: 'ASSIGNMENT_SUSPENDED', title: `Assignment suspended: ${a.project_name}`,
    body: `${reason || 'Pending certification check'}. Certification: ${cert.detail}`, entity_type: 'assignment', entity_id: assignmentId, link: '/my-schedule' });
  return { assignment: getAssignment(db, assignmentId), certification: cert };
}

export function reinstateAssignment(db, pm, assignmentId) {
  const a = getAssignment(db, assignmentId);
  requireProjectAuthority(db, pm, a.project_id);
  if (a.status !== 'suspended') throw conflict('NOT_SUSPENDED', 'Assignment is not suspended');
  const cert = checkCertification(db, a.specialist_id, DEFAULT_CERT, a.start_date < today() ? today() : a.start_date, a.end_date);
  if (!cert.pass) throw conflict('CERTIFICATION_NOT_CURRENT', cert.detail);
  db.run(`UPDATE assignments SET status = CASE WHEN client_approval = 1 THEN 'confirmed' ELSE 'proposed' END, suspension_reason = NULL
          WHERE assignment_id = ?`, assignmentId);
  logAudit(db, pm.user_id, 'REINSTATE_ASSIGNMENT', 'assignment', assignmentId, cert.detail);
  notify(db, [a.specialist_id], { type: 'ASSIGNMENT_REINSTATED', title: `Assignment reinstated: ${a.project_name}`, body: cert.detail,
    entity_type: 'assignment', entity_id: assignmentId, link: '/my-schedule' });
  return getAssignment(db, assignmentId);
}

export function listRequests(db, user) {
  let rows = db.all(`SELECT r.*, p.name AS project_name, p.client_id, u.name AS requested_by_name FROM specialist_requests r
                     JOIN projects p ON p.project_id = r.project_id JOIN users u ON u.user_id = r.requested_by ORDER BY r.created_at DESC`);
  if (user.user_type === 'client') rows = rows.filter((r) => r.client_id === user.client_id);
  else rows = rows.filter((r) => projectAuthority(db, user, r.project_id).allowed);
  return rows.map((r) => ({
    ...r,
    assignments: db.all('SELECT assignment_id FROM assignments WHERE request_id = ? ORDER BY created_at', r.request_id)
      .map((a) => getAssignment(db, a.assignment_id)),
  }));
}

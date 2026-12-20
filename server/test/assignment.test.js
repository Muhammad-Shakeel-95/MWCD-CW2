import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const ctx = await setup();
let requestId, assignmentId;

// 2 Dec 2026 is a Wednesday; 5 Dec is a Saturday.
test('Request Specialist Assistance for an urgent part-day inspection', async () => {
  const pat = await ctx.as('parveen');
  const r = await pat.post('/api/specialist-requests', { project_id: 'PRJ-100', required_expertise: 'corrosion', is_urgent: true,
    start_date: '2026-12-02', end_date: '2026-12-04', start_time: '09:00', end_time: '13:00' });
  assert.equal(r.status, 201);
  requestId = r.body.request_id;
});

test('Check Specialist Suitability: all four case-study criteria, with next availability (UC-B1 6a)', async () => {
  const pat = await ctx.as('parveen');
  const { body } = await pat.get(`/api/specialist-requests/${requestId}/candidates`);
  const by = Object.fromEntries(body.candidates.map((c) => [c.user_id, c]));
  assert.equal(by['u-sameer'].checks.availability.pass, false);
  assert.match(by['u-sameer'].checks.availability.detail, /2026-12-02 08:00-10:00/);
  assert.equal(by['u-sameer'].checks.availability.next_available, '2026-12-03');
  assert.equal(by['u-tariq'].checks.client_acceptance.pass, false);
  assert.equal(by['u-ehsan'].checks.experience.pass, false);
  const hist = by['u-sameer'].checks.experience.history;
  assert.ok(hist.some((h) => h.generalised && h.client === 'confidential client'));
  assert.ok(!JSON.stringify(hist).includes('Corvia'));
});

test('Candidates are only available to a Project Manager authorised on the project (gap 3)', async () => {
  const petra = await ctx.as('pervaiz');
  assert.equal((await petra.get(`/api/specialist-requests/${requestId}/candidates`)).status, 403);
});

test('Certification must be valid for the WHOLE assignment, not just the start', async () => {
  const petra = await ctx.as('pervaiz');
  const r = await petra.post('/api/specialist-requests', { project_id: 'PRJ-200', required_expertise: 'corrosion',
    start_date: '2026-12-07', end_date: '2026-12-15', start_time: '09:00', end_time: '12:00' });
  const { body } = await petra.get(`/api/specialist-requests/${r.body.request_id}/candidates`);
  const tara = body.candidates.find((c) => c.user_id === 'u-tariq');
  assert.equal(tara.checks.certification.pass, false);
  assert.match(tara.checks.certification.detail, /expires on 2026-12-10, before the assignment ends/);
});

test('An unsuitable specialist cannot be proposed', async () => {
  const pat = await ctx.as('parveen');
  const r = await pat.post(`/api/specialist-requests/${requestId}/assignments`, { specialist_id: 'u-sameer' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'NOT_SUITABLE');
});

test('First confirmed reservation wins; the client receives an approval task (UC-B1 step 11)', async () => {
  const pat = await ctx.as('parveen');
  const r = await pat.post('/api/specialist-requests', { project_id: 'PRJ-100', required_expertise: 'corrosion', is_urgent: true,
    start_date: '2026-12-03', end_date: '2026-12-04', start_time: '09:00', end_time: '13:00' });
  requestId = r.body.request_id;
  const a = await pat.post(`/api/specialist-requests/${requestId}/assignments`, { specialist_id: 'u-sameer' });
  assert.equal(a.status, 201);
  assignmentId = a.body.assignment_id;
  assert.equal(a.body.reservations.length, 2);
  assert.throws(() => ctx.db.run(`INSERT INTO reservations (reservation_id, assignment_id, specialist_id, office_id, date, start_time, end_time)
                                  VALUES ('RSV-X', 'ASG-OLD', 'u-sameer', 'HOU', '2026-12-03', '11:00', '15:00')`), /RESERVATION_CONFLICT/);
  const cara = await ctx.as('chandni');
  assert.ok((await cara.get('/api/notifications')).body.some((n) => n.type === 'APPROVE_SPECIALIST' && n.entity_id === assignmentId));
});

test('Assignments cannot be read across clients by ID', async () => {
  const cole = await ctx.as('chaman');
  assert.equal((await cole.get(`/api/assignments/${assignmentId}`)).status, 404);
  const cara = await ctx.as('chandni');
  assert.equal((await cara.get(`/api/assignments/${assignmentId}`)).status, 200);
  const sam = await ctx.as('sameer');
  assert.ok((await sam.get('/api/me/assignments')).body.some((a) => a.assignment_id === assignmentId));
});

test('Approve Proposed Specialist: only the project client; approval issues travel and access and notifies PM and specialist', async () => {
  const cole = await ctx.as('chaman');
  const wrong = await cole.post(`/api/assignments/${assignmentId}/client-decision`, { approve: true });
  assert.equal(wrong.status, 403);
  const cara = await ctx.as('chandni');
  const ok = await cara.post(`/api/assignments/${assignmentId}/client-decision`, { approve: true });
  assert.equal(ok.body.status, 'confirmed');
  assert.ok(ok.body.travel_arrangement_ref && ok.body.access_permission_ref);
  const sam = await ctx.as('sameer');
  assert.ok((await sam.get('/api/notifications')).body.some((n) => n.type === 'ASSIGNMENT_CONFIRMED'));
});

test('Replace Specialist: original stays until the client approves the replacement; then released and travel/access revoked (UC-B3)', async () => {
  const cara = await ctx.as('chandni');
  ctx.db.run("INSERT INTO authorised_personnel (client_id, user_id) VALUES ('C-HAL', 'u-tariq')");
  const pat = await ctx.as('parveen');
  const noReason = await pat.post(`/api/assignments/${assignmentId}/replace`, { specialist_id: 'u-tariq' });
  assert.equal(noReason.body.error.code, 'REASON_REQUIRED');
  const r = await pat.post(`/api/assignments/${assignmentId}/replace`, { specialist_id: 'u-tariq', reason: 'Sameer needed elsewhere' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.original.status, 'confirmed', 'original stays assigned until the replacement is confirmed (7a)');
  assert.equal(r.body.assignment.status, 'proposed');
  assert.equal(r.body.assignment.client_approval, 0);
  const newId = r.body.assignment.assignment_id;
  const ok = await cara.post(`/api/assignments/${newId}/client-decision`, { approve: true });
  assert.equal(ok.body.status, 'confirmed');
  const old = ctx.db.get(`SELECT status FROM assignments WHERE assignment_id = '${assignmentId}'`);
  assert.equal(old.status, 'replaced');
  assert.equal(ctx.db.get(`SELECT count(*) AS n FROM reservations WHERE assignment_id = '${assignmentId}' AND status = 'confirmed'`).n, 0);
  const sam = await ctx.as('sameer');
  assert.ok((await sam.get('/api/notifications')).body.some((n) => n.type === 'ASSIGNMENT_RELEASED'));
  assignmentId = newId;
});

test('Client rejects a replacement with a reason: the original specialist stays assigned', async () => {
  const pat = await ctx.as('parveen');
  const cara = await ctx.as('chandni');
  ctx.db.run("INSERT OR IGNORE INTO authorised_personnel (client_id, user_id) VALUES ('C-HAL', 'u-sameer')");
  const r = await pat.post(`/api/assignments/${assignmentId}/replace`, { specialist_id: 'u-sameer', reason: 'test' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rej = await cara.post(`/api/assignments/${r.body.assignment.assignment_id}/client-decision`, { approve: false });
  assert.equal(rej.body.error.code, 'REASON_REQUIRED');
  const ok = await cara.post(`/api/assignments/${r.body.assignment.assignment_id}/client-decision`, { approve: false, reason: 'Prefer the current specialist' });
  assert.equal(ok.body.status, 'rejected');
  assert.equal(ctx.db.get(`SELECT status FROM assignments WHERE assignment_id = '${assignmentId}'`).status, 'confirmed');
});

test('Suspend Assignment pending a certification check, specialist notified; reinstate', async () => {
  const pat = await ctx.as('parveen');
  const s = await pat.post(`/api/assignments/${assignmentId}/suspend`, { reason: 'Pending certification check' });
  assert.equal(s.body.assignment.status, 'suspended');
  assert.ok('pass' in s.body.certification);
  const tara = await ctx.as('tariq');
  assert.ok((await tara.get('/api/notifications')).body.some((n) => n.type === 'ASSIGNMENT_SUSPENDED'));
  const back = await pat.post(`/api/assignments/${assignmentId}/reinstate`);
  assert.equal(back.body.status, 'confirmed');
});

test('Extend Existing Booking: adds slots to a live assignment; overlapping confirmed time is refused; own projects only', async () => {
  const pat = await ctx.as('parveen');
  const ok = await pat.post('/api/assignments/ASG-OLD/extend', { slots: [{ date: '2026-12-07', start_time: '08:00', end_time: '10:00' }] });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.ok(ok.body.reservations.some((r) => r.date === '2026-12-07'));
  const clash = await pat.post('/api/assignments/ASG-OLD/extend', { slots: [{ date: '2026-12-07', start_time: '09:00', end_time: '11:00' }] });
  assert.equal(clash.body.error.code, 'RESERVATION_CONFLICT');
  const bad = await pat.post('/api/assignments/ASG-OLD/extend', { slots: [] });
  assert.equal(bad.body.error.code, 'INVALID_SLOTS');
  const petra = await ctx.as('pervaiz');
  assert.equal((await petra.post('/api/assignments/ASG-OLD/extend', { slots: [{ date: '2026-12-08', start_time: '08:00', end_time: '10:00' }] })).status, 403);
});

test('Download Guidance is refused while the engineer\'s assignment on the project is suspended', async () => {
  const pat = await ctx.as('parveen');
  await pat.post('/api/assignments/ASG-OLD/suspend', { reason: 'Pending certification check' });
  await pat.put('/api/projects/PRJ-300/members/u-sameer', { active: true });
  const sam = await ctx.as('sameer');
  const ins = await sam.post('/api/inspections', { project_id: 'PRJ-300', installation_id: 'I-HAL-2', variant_id: 'master' });
  assert.equal(ins.status, 201, JSON.stringify(ins.body));
  const r = await sam.post('/api/guidance/download', { inspection_id: ins.body.inspection_id });
  assert.equal(r.body.error.code, 'ASSIGNMENT_SUSPENDED');
});
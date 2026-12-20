import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const ctx = await setup();
let pkg;

test('Download Guidance for Offline Use packages the pinned version', async () => {
  const alice = await ctx.as('ali');
  const r = await alice.post('/api/guidance/download', { inspection_id: 'INS-1' });
  assert.equal(r.status, 201);
  assert.equal(r.body.version.version_id, 'PV-PRV-1');
  pkg = r.body.package_id;
});

test('Guidance packages can only be checked by their owner (gap 1)', async () => {
  const raj = await ctx.as('ehsan');
  assert.equal((await raj.get(`/api/guidance/${pkg}/updates`)).status, 404);
});

test('While offline: a newer version is published -> reported on reconnect (Check for updates)', async () => {
  const rita = await ctx.as('rabia'), leo = await ctx.as('laila'), kim = await ctx.as('kamran');
  const v = (await rita.get('/api/versions/PV-PRV-2')).body;
  await rita.post('/api/versions/PV-PRV-2/reviews', { outcome: 'approved', content_hash: v.content_hash });
  await leo.post('/api/versions/PV-PRV-2/reviews', { outcome: 'approved', content_hash: v.content_hash });
  await kim.post('/api/versions/PV-PRV-2/publish', { publication_type: 'standard' });
  const alice = await ctx.as('ali');
  const u = await alice.get(`/api/guidance/${pkg}/updates`);
  assert.equal(u.body.up_to_date, false);
  assert.ok(u.body.notices.some((n) => n.type === 'new_version'));
});

const offline = { submission_id: 'SUB-ali-0002', inspection_id: 'INS-1', based_on_record: 'REC-1', version_id: 'PV-PRV-1', exception_ref: 'DEC-1',
  observations: 'Day 2 (offline): PRV-14 seat leakage at 95% set pressure; valve tagged out.', recorded_at: '2026-11-13T15:00:00Z',
  sent_date: '2026-11-15T08:00:00Z', client_signature: 'Chandni Aziz (Halden)' };

test('Submit: client-signed offline record conflicts with the second team -> flagged, PM gets a consolidation task, updates returned', async () => {
  const alice = await ctx.as('ali');
  const r = await alice.post('/api/submissions', offline);
  assert.equal(r.status, 201);
  assert.equal(r.body.duplicate, false);
  assert.equal(r.body.record.has_conflict, 1);
  assert.equal(r.body.record.version_id, 'PV-PRV-1');
  assert.equal(r.body.record.exception_ref, 'DEC-1');
  assert.ok(r.body.flags.some((f) => f.includes('REC-2')));
  assert.ok(r.body.flags.some((f) => f.includes('Possibly superseded guidance')));
  assert.ok(r.body.updates.notices.length > 0, 'updates are delivered with the acknowledgement (UC-C3 step 7)');
  assert.ok(r.body.record.signed_copy);
  const pat = await ctx.as('parveen');
  assert.ok((await pat.get('/api/notifications')).body.some((n) => n.type === 'CONSOLIDATE_RECORD' && n.task_status === 'open'));
});

test('Exception reference must be a temporary exception of the same project', async () => {
  const alice = await ctx.as('ali');
  const r = await alice.post('/api/submissions', { ...offline, submission_id: 'SUB-x', exception_ref: 'DEC-NOPE' });
  assert.equal(r.body.error.code, 'INVALID_EXCEPTION');
});

test('Engineer cannot tell if it arrived and sends it again -> acknowledged, not stored twice', async () => {
  const alice = await ctx.as('ali');
  const status = await alice.get('/api/submissions/SUB-ali-0002');
  assert.equal(status.body.received, true);
  const again = await alice.post('/api/submissions', offline);
  assert.equal(again.status, 200);
  assert.equal(again.body.duplicate, true);
  assert.equal(ctx.db.get("SELECT count(*) AS n FROM inspection_records WHERE inspection_id = 'INS-1'").n, 3);
  assert.equal((await alice.get('/api/submissions/SUB-never-sent')).body.received, false);
});

test('Records cannot be read across clients by ID (gap 1)', async () => {
  const cole = await ctx.as('chaman');
  assert.equal((await cole.get('/api/records/REC-1')).status, 404);
  const cara = await ctx.as('chandni');
  assert.equal((await cara.get('/api/records/REC-1')).status, 200);
});

test("The client's signed copy never changes (API and database)", async () => {
  const alice = await ctx.as('ali');
  const signed = ctx.db.get("SELECT record_id FROM submissions WHERE submission_id = 'SUB-ali-0002'").record_id;
  const r = await alice.patch(`/api/records/${signed}`, { observations: 'changed later' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'SIGNED_COPY_IMMUTABLE');
});

test('Inspection cannot be completed while the conflict is unresolved (UC-C2 step 4)', async () => {
  const alice = await ctx.as('ali');
  const r = await alice.post('/api/inspections/INS-1/complete');
  assert.equal(r.body.error.code, 'CONFLICT_UNRESOLVED');
});

test('Consolidate: reason required; unresolved keeps Conflict and asks engineers (3a); resolved clears it, notifies engineers and client', async () => {
  const pat = await ctx.as('parveen');
  const signed = ctx.db.get("SELECT record_id FROM submissions WHERE submission_id = 'SUB-ali-0002'").record_id;
  const noReason = await pat.post('/api/records/consolidate', { inspection_id: 'INS-1', source_record_ids: ['REC-2', signed], observations: 'x' });
  assert.equal(noReason.body.error.code, 'REASON_REQUIRED');
  const pending = await pat.post('/api/records/consolidate', { inspection_id: 'INS-1', source_record_ids: ['REC-2', signed],
    observations: 'Draft merge', reason: 'PRV-12 results contradict', resolved: false });
  assert.equal(pending.status, 201);
  assert.equal(ctx.db.get("SELECT is_flagged FROM inspections WHERE inspection_id = 'INS-1'").is_flagged, 1);
  const raj = await ctx.as('ehsan');
  assert.ok((await raj.get('/api/notifications')).body.some((n) => n.type === 'CLARIFY_FINDINGS'));
  const c = await pat.post('/api/records/consolidate', { inspection_id: 'INS-1', source_record_ids: ['REC-2', signed],
    observations: 'Consolidated: PRV-12 lifted at 99% after cleaning; PRV-14 tagged out for seat leakage.', reason: 'Ehsan confirmed retest', request_client_signature: true });
  assert.equal(c.status, 201);
  assert.deepEqual(c.body.sources.sort(), ['REC-2', signed].sort());
  assert.equal(ctx.db.get("SELECT is_flagged FROM inspections WHERE inspection_id = 'INS-1'").is_flagged, 0);
  const cara = await ctx.as('chandni');
  const signedRec = (await cara.get(`/api/records/${signed}`)).body;
  assert.equal(JSON.parse(signedRec.signed_copy).observations, offline.observations);
  const notes = (await cara.get('/api/notifications')).body;
  assert.ok(notes.some((n) => n.type === 'RECORD_CONSOLIDATED'));
  assert.ok(notes.some((n) => n.type === 'SIGN_RECORD'));
});

test('Complete the inspection once consolidated', async () => {
  const alice = await ctx.as('ali');
  const r = await alice.post('/api/inspections/INS-1/complete');
  assert.equal(r.body.status, 'completed');
  assert.ok(r.body.completed_at);
});

test('Client can sign an unsigned record of its own project only', async () => {
  const cara = await ctx.as('chandni');
  const s = await cara.post('/api/records/REC-2/sign', { signatory: 'Chandni Aziz' });
  assert.ok(s.body.signed_copy);
  const again = await cara.post('/api/records/REC-2/sign', {});
  assert.equal(again.body.error.code, 'ALREADY_SIGNED');
  const cole = await ctx.as('chaman');
  assert.equal((await cole.post('/api/records/REC-1/sign', {})).status, 403);
});

test('Partner engineer sees each competing client project separately', async () => {
  const paul = await ctx.as('pasha');
  const ids = (await paul.get('/api/me/projects')).body.map((p) => p.project_id).sort();
  assert.deepEqual(ids, ['PRJ-100', 'PRJ-200']);
  const ins = (await paul.get('/api/inspections')).body;
  assert.ok(ins.every((i) => ['PRJ-100', 'PRJ-200'].includes(i.project_id)));
});

test('Record performed during a suspended assignment is accepted but flagged, and the PM is told (UC-C3 4a)', async () => {
  ctx.db.run(`INSERT INTO assignments (assignment_id, request_id, specialist_id, status) VALUES ('ASG-SUSP', 'REQ-OLD', 'u-ehsan', 'suspended')`);
  const raj = await ctx.as('ehsan');
  const ins = await raj.post('/api/inspections', { project_id: 'PRJ-300', installation_id: 'I-HAL-2' });
  assert.equal(ins.status, 201);
  const r = await raj.post('/api/submissions', { submission_id: 'SUB-ehsan-susp', inspection_id: ins.body.inspection_id, observations: 'Pipe wall OK' });
  assert.equal(r.status, 201);
  assert.ok(r.body.flags.some((f) => f.startsWith('Performed during suspension')));
});

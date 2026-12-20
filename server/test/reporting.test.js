import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const ctx = await setup();

test('Demonstrate Inspection Evidence: what was available, who authorised it, was the engineer qualified; gaps stated; access logged', async () => {
  const sean = await ctx.as('saad');
  const r = await sean.get('/api/evidence/inspections/INS-1');
  assert.equal(r.status, 200);
  const e = r.body;
  assert.equal(e.information_available.version_id, 'PV-PRV-1');
  assert.equal(e.information_available.hash_verified, true);
  assert.equal(e.information_available.published_when_inspection_began, true);
  assert.ok(e.information_available.approvals.every((a) => a.approved_exact_content));
  const exc = e.who_authorised.find((d) => d.is_temporary_exception);
  assert.equal(exc.authorised_by_name, 'Saima Rauf');
  assert.equal(exc.valid_at_start, true);
  assert.equal(e.engineer_qualified.pass, true);
  assert.equal(e.engineer_qualified.on_client_list, true);
  assert.ok(e.records.every((rec) => Array.isArray(rec.submissions)), 'submission history included');
  assert.ok(e.gaps.some((g) => g.includes('No specialist assignment')));
  assert.ok(e.audit_trail.length >= 4);
  assert.ok(ctx.db.get("SELECT 1 AS ok FROM audit_records WHERE action = 'EVIDENCE_ACCESSED' AND entity_id = 'INS-1'"), 'evidence access is logged (gap 7)');
});

test('Evidence export carries a report hash and the procedure content hash', async () => {
  const sean = await ctx.as('saad');
  const r = await sean.get('/api/evidence/inspections/INS-1/export');
  assert.equal(r.status, 200);
  assert.match(r.body.report_sha256, /^[0-9a-f]{64}$/);
  assert.equal(r.body.procedure_content_sha256, r.body.report.information_available.content_hash);
});

test('Evidence is not available to an engineer, or to a PM of another project', async () => {
  const alice = await ctx.as('ali');
  assert.equal((await alice.get('/api/evidence/inspections/INS-1')).status, 403);
  const petra = await ctx.as('pervaiz');
  assert.equal((await petra.get('/api/evidence/inspections/INS-1')).status, 404);
});

test('Dashboard: fixed completed quarters, small counts suppressed, restricted excluded, variants count as reuse (gap 8)', async () => {
  const dana = await ctx.as('danish');
  const { body } = await dana.get('/api/dashboard');
  assert.deepEqual(body.available_periods, ['2026-Q3', '2026-Q2', '2026-Q1', '2025-Q4']);
  const q3 = body.periods[0].offices;
  const london = q3.find((o) => o.office === 'London');
  const houston = q3.find((o) => o.office === 'Houston');
  const singapore = q3.find((o) => o.office === 'Singapore');
  assert.equal(london.inspections, 3);
  assert.equal(london.reuse_of_master, 4);          // 3 Houston inspections + the Sao Paulo translation (AS-25)
  assert.equal(houston.inspections, 3);
  assert.equal(singapore.inspections, '<3');       // restricted Corvia project excluded
  assert.ok(!JSON.stringify(body).includes('Corvia') && !JSON.stringify(body).includes('Halden'));
  assert.equal(body.periods[0].duplicates_removed.duplicate_resources_removed, 'incomplete');
});

test('Dashboard: region filter, custom periods refused, CSV export with the same controlled figures (UC-D6)', async () => {
  const dana = await ctx.as('danish');
  const eu = (await dana.get('/api/dashboard?region=Europe&period=2026-Q3')).body;
  assert.equal(eu.periods.length, 1);
  assert.ok(eu.periods[0].offices.every((o) => o.region === 'Europe'));
  const custom = await dana.get('/api/dashboard?period=2026-11');
  assert.equal(custom.body.error.code, 'CUSTOM_PERIOD_REFUSED');
  const csv = await dana.get('/api/dashboard?format=csv&period=2026-Q3');
  assert.match(csv.text, /^period,office,region/);
  assert.ok(csv.text.includes('2026-Q3,London,Europe,3,4'));
});

test('Only directors see the dashboard', async () => {
  const pat = await ctx.as('parveen');
  assert.equal((await pat.get('/api/dashboard')).status, 403);
});

test('Record Decisions; a departure from the procedure waits for a Supervisor to Authorise Temporary Exception with an expiry', async () => {
  const alice = await ctx.as('ali');
  const d = await alice.post('/api/projects/PRJ-100/decisions', { description: 'Agreed to inspect PRV-14 first' });
  assert.equal(d.status, 201);
  const ex = await alice.post('/api/projects/PRJ-100/decisions', { description: 'Skip step 3', is_temporary_exception: true, inspection_id: 'INS-1' });
  assert.equal(ex.status, 201);
  assert.equal(ex.body.authorised_by, null);
  const sue = await ctx.as('saima');
  assert.ok((await sue.get('/api/notifications')).body.some((n) => n.type === 'AUTHORISE_EXCEPTION' && n.entity_id === ex.body.decision_id));
  assert.equal((await alice.post(`/api/decisions/${ex.body.decision_id}/authorise`, { expiry_date: '2026-12-01' })).status, 403);
  const noExp = await sue.post(`/api/decisions/${ex.body.decision_id}/authorise`, {});
  assert.equal(noExp.body.error.code, 'EXPIRY_REQUIRED');
  const ok = await sue.post(`/api/decisions/${ex.body.decision_id}/authorise`, { expiry_date: '2026-12-01' });
  assert.equal(ok.body.authorised_by, 'u-saima');
  assert.equal((await sue.post(`/api/decisions/${d.body.decision_id}/authorise`, { expiry_date: '2026-12-01' })).body.error.code, 'NOT_AN_EXCEPTION');
  const cara = await ctx.as('chandni');
  assert.equal((await cara.post('/api/projects/PRJ-100/decisions', { description: 'Client says skip it' })).status, 403);
  const wrongIns = await alice.post('/api/projects/PRJ-100/decisions', { description: 'x', inspection_id: 'INS-H03' });
  assert.equal(wrongIns.body.error.code, 'UNKNOWN_INSPECTION');
});

test('Archive Project applies the retention policy; a project on dispute hold cannot be archived', async () => {
  const pat = await ctx.as('parveen');
  assert.equal((await pat.get('/api/retention-policies/project')).body.retention_years, 7);
  ctx.db.run("UPDATE projects SET on_dispute_hold = 1 WHERE project_id = 'PRJ-300'");
  assert.equal((await pat.post('/api/projects/PRJ-300/archive')).body.error.code, 'DISPUTE_HOLD');
  ctx.db.run("UPDATE projects SET on_dispute_hold = 0 WHERE project_id = 'PRJ-300'");
  const a = await pat.post('/api/projects/PRJ-300/archive');
  assert.equal(a.body.status, 'closed');
  assert.ok(a.body.retention_until);
  assert.equal((await pat.post('/api/projects/PRJ-300/decisions', { description: 'late' })).body.error.code, 'PROJECT_ARCHIVED');
  const petra = await ctx.as('pervaiz');
  assert.equal((await petra.post('/api/projects/PRJ-100/archive')).body.error.code, 'PROJECT_MANAGER_ONLY');
});
test('Restricted project details are hidden from non-members (404)', async () => {
  const pat = await ctx.as('parveen');
  assert.equal((await pat.get('/api/projects/PRJ-200')).status, 404);
});

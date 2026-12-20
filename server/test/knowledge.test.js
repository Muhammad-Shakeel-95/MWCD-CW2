import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const ctx = await setup();

test('Protect Confidential Client Relationship: restricted titles are hidden completely, not just the files', async () => {
  const pat = await ctx.as('parveen');
  const list = (await pat.get('/api/resources?q=')).body.map((r) => r.title);
  assert.ok(!list.some((t) => t.includes('Corvia')), 'restricted Corvia title leaked to a non-member');
  const direct = await pat.get('/api/resources/LES-COR');
  assert.equal(direct.status, 404, 'must not even confirm the resource exists');
  const petra = await ctx.as('pervaiz');
  assert.ok((await petra.get('/api/resources?q=Corvia')).body.some((r) => r.resource_id === 'LES-COR'));
});

test('Knowledge Steward and Director do not see restricted resources or projects they are not part of (gap 2)', async () => {
  const kim = await ctx.as('kamran');
  assert.ok(!(await kim.get('/api/resources?q=Corvia')).body.length);
  const dana = await ctx.as('danish');
  const projects = (await dana.get('/api/me/projects')).body;
  assert.ok(!JSON.stringify(projects).includes('Corvia'));
  assert.equal((await dana.get('/api/projects/PRJ-200')).status, 404);
});

test('Discover Resources finds experts; restricted project history is generalised (UC-A1)', async () => {
  const pat = await ctx.as('parveen');
  const experts = (await pat.get('/api/experts?q=corrosion')).body;
  const sam = experts.find((e) => e.user_id === 'u-sameer');
  assert.ok(sam);
  assert.ok(sam.history.some((h) => h.generalised && h.client === 'confidential client'));
  assert.ok(!JSON.stringify(experts).includes('Corvia'));
});

test('Reading a version by ID requires access to its procedure; unknown version independence is 404 not 500 (gap 1)', async () => {
  const rita = await ctx.as('rabia');
  assert.equal((await rita.get('/api/versions/PV-PRV-1')).status, 200);
  assert.equal((await rita.get('/api/versions/NOPE/independence')).status, 404);
});

test('Reviewer independence: a reviewer who contributed a section cannot approve the version', async () => {
  const rob = await ctx.as('rizwan');
  const v = (await rob.get('/api/versions/PV-PRV-2')).body;
  assert.ok(v.changes_from_previous.some((c) => c.title === 'Bench test method'), 'reviewer sees differences from the previous version');
  const r = await rob.post('/api/versions/PV-PRV-2/reviews', { outcome: 'approved', content_hash: v.content_hash });
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'REVIEWER_NOT_INDEPENDENT');
  assert.match(r.body.error.details.join(), /Bench test method/);
});

test('Approval is tied to the exact content: approving a different copy is refused', async () => {
  const rita = await ctx.as('rabia');
  const r = await rita.post('/api/versions/PV-PRV-2/reviews', { outcome: 'approved', content_hash: 'hash-of-an-old-copy' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'STALE_COPY');
});

test('Version content and section ownership cannot change once submitted (database trigger, AS-08)', () => {
  assert.throws(() => ctx.db.run("UPDATE sections SET body = 'edited' WHERE section_id = 'SEC-1-1'"), /VERSION_IMMUTABLE/);
  assert.throws(() => ctx.db.run("UPDATE sections SET usage_restriction = NULL WHERE section_id = 'SEC-1-3'"), /VERSION_IMMUTABLE/);
  assert.throws(() => ctx.db.run("UPDATE sections SET contributed_by = 'u-rabia' WHERE section_id = 'SEC-1-2'"), /VERSION_IMMUTABLE/);
  assert.throws(() => ctx.db.run("UPDATE procedure_versions SET title = 'x' WHERE version_id = 'PV-PRV-1'"), /VERSION_IMMUTABLE/);
});

test('Two independent approvals -> Approved and the Knowledge Steward gets a publish task (UC-A4 step 8)', async () => {
  const rita = await ctx.as('rabia');
  const leo = await ctx.as('laila');
  const v = (await rita.get('/api/versions/PV-PRV-2')).body;
  const a1 = await rita.post('/api/versions/PV-PRV-2/reviews', { outcome: 'approved', content_hash: v.content_hash });
  assert.equal(a1.body.status, 'under_review');
  const a2 = await leo.post('/api/versions/PV-PRV-2/reviews', { outcome: 'approved', content_hash: v.content_hash });
  assert.equal(a2.body.status, 'approved');
  const kim = await ctx.as('kamran');
  const tasks = (await kim.get('/api/notifications')).body;
  assert.ok(tasks.some((n) => n.type === 'PUBLISH_REVISION' && n.entity_id === 'PV-PRV-2' && n.task_status === 'open'));
});

test('Publish as Mandatory needs a deadline; publication notifies the projects using the procedure', async () => {
  const kim = await ctx.as('kamran');
  const noDeadline = await kim.post('/api/versions/PV-PRV-2/publish', { publication_type: 'mandatory' });
  assert.equal(noDeadline.body.error.code, 'DEADLINE_REQUIRED');
  const pub = await kim.post('/api/versions/PV-PRV-2/publish', { publication_type: 'standard' });
  assert.equal(pub.body.version.status, 'published');
  assert.equal(pub.body.version.publication_type, 'standard');
  assert.ok(pub.body.affected.some((a) => a.inspection_id === 'INS-1'));
  const ins = ctx.db.get("SELECT version_id FROM inspections WHERE inspection_id = 'INS-1'");
  assert.equal(ins.version_id, 'PV-PRV-1', 'active work must stay on the version it started with');
  const pat = await ctx.as('parveen');
  assert.ok((await pat.get('/api/notifications')).body.some((n) => n.type === 'VERSION_PUBLISHED' && n.entity_id === 'PRJ-100'));
});

test('Request changes returns the revision to the author with a comment (UC-A4 6a)', async () => {
  const alice = await ctx.as('ali');
  const sub = await alice.post('/api/procedures/PROC-PRV/versions', {
    title: 'Pressure Relief Valve Inspection Procedure', is_correction: true,
    sections: [{ from_section_id: 'SEC-2-1', body: 'Scope (corrected): includes pilot-operated valves in steam service.' },
               { from_section_id: 'SEC-2-2' }, { from_section_id: 'SEC-2-3' }] });
  assert.equal(sub.status, 201);
  assert.equal(sub.body.status, 'under_review');
  assert.equal(sub.body.sections[0].contributed_by, 'u-ali');
  assert.equal(sub.body.sections[1].contributed_by, 'u-rizwan');
  assert.equal(sub.body.hash_verified, true);
  const rita = await ctx.as('rabia');
  const noComment = await rita.post(`/api/versions/${sub.body.version_id}/reviews`, { outcome: 'changes_requested', content_hash: sub.body.content_hash });
  assert.equal(noComment.body.error.code, 'COMMENT_REQUIRED');
  const r = await rita.post(`/api/versions/${sub.body.version_id}/reviews`, { outcome: 'changes_requested', content_hash: sub.body.content_hash, comment: 'Cite the steam code' });
  assert.equal(r.body.status, 'changes_requested');
  assert.ok((await alice.get('/api/notifications')).body.some((n) => n.type === 'REVISION_RETURNED'));
});

test('A newer revision blocks approval of the older one (UC-A4 7a)', async () => {
  const alice = await ctx.as('ali');
  const v4 = await alice.post('/api/procedures/PROC-PRV/versions', { title: 'Pressure Relief Valve Inspection Procedure',
    sections: [{ from_section_id: 'SEC-2-1' }, { from_section_id: 'SEC-2-2' }, { from_section_id: 'SEC-2-3' }] });
  const v5 = await alice.post('/api/procedures/PROC-PRV/versions', { title: 'Pressure Relief Valve Inspection Procedure',
    sections: [{ from_section_id: 'SEC-2-1', body: 'Scope v5' }, { from_section_id: 'SEC-2-2' }, { from_section_id: 'SEC-2-3' }] });
  const rita = await ctx.as('rabia');
  const r = await rita.post(`/api/versions/${v4.body.version_id}/reviews`, { outcome: 'approved', content_hash: v4.body.content_hash });
  assert.equal(r.body.error.code, 'NEWER_REVISION_EXISTS');
  assert.equal(r.body.error.details.latest, v5.body.version_id);
});

test('Client content may only be an appendix and is tagged view only (AS-09)', async () => {
  const alice = await ctx.as('ali');
  const bad = await alice.post('/api/procedures/PROC-PRV/versions', {
    title: 'PRV procedure', sections: [{ title: 'Halden steps', body: 'copied', owner_type: 'client', owner_client_id: 'C-HAL' }] });
  assert.equal(bad.body.error.code, 'CLIENT_CONTENT_NOT_REUSABLE');
  const ok = await alice.post('/api/procedures/PROC-PRV/versions', {
    title: 'PRV procedure', sections: [{ title: 'Appendix B', body: 'site note', owner_type: 'client', owner_client_id: 'C-HAL', is_appendix: 1 }] });
  assert.equal(ok.body.sections[0].usage_restriction, 'view only: no reuse in shared guidance');
});

test('Withdrawal: scope lists every section and variant; disputed sections pause; others freeze; variants flagged; people notified (UC-A7)', async () => {
  const paul = await ctx.as('pasha');
  const w = await paul.post('/api/withdrawals', { procedure_id: 'PROC-PRV', reason: 'Commercial decision' });
  assert.equal(w.status, 201);
  const kim = await ctx.as('kamran');
  const scope = (await kim.get(`/api/withdrawals/${w.body.request_id}/scope`)).body;
  assert.ok(scope.sections.length >= 3);
  assert.ok(scope.variants.some((v) => v.variant_id === 'AV-PRV-PT'));
  const disputed = scope.sections.at(-1).section_id;   // ownership of the newest copy is disputed; the rest proceed
  const p = await kim.post(`/api/withdrawals/${w.body.request_id}/process`, { disputed_section_ids: [disputed] });
  assert.equal(p.body.sections_frozen, scope.sections.length - 1);
  assert.equal(p.body.disputed_sections, disputed);
  assert.equal(ctx.db.get(`SELECT is_withdrawn FROM sections WHERE section_id = '${disputed}'`).is_withdrawn, 0);
  const v1 = (await kim.get('/api/versions/PV-PRV-1')).body;
  assert.equal(v1.sections.length, 3, 'historical version still complete');
  assert.equal(ctx.db.get("SELECT needs_rework FROM approved_variants WHERE variant_id = 'AV-PRV-PT'").needs_rework, 1);
  assert.ok((await paul.get('/api/notifications')).body.some((n) => n.type === 'WITHDRAWAL_DONE'));
  const alice = await ctx.as('ali');
  const reuse = await alice.post('/api/procedures/PROC-PRV/versions', { title: 'x', sections: [{ from_section_id: 'SEC-2-2' }] });
  assert.equal(reuse.body.error.code, 'PARTNER_CONTENT_WITHDRAWN');
});

test('Publication is blocked while a revision contains withdrawn sections (UC-A5 E1)', async () => {
  // v4 (submitted earlier) carries the partner's bench-test section, now withdrawn
  ctx.db.run("UPDATE procedure_versions SET status = 'approved' WHERE version_no = 4 AND procedure_id = 'PROC-PRV'");
  const kim = await ctx.as('kamran');
  const r = await kim.post('/api/versions/PV-PRV-4/publish', { publication_type: 'standard' });
  assert.equal(r.body.error.code, 'WITHDRAWN_CONTENT');
});

test('Adapt Procedure: the Regional Engineering Lead for that region approves; not their own; not another region (UC-A3)', async () => {
  const alice = await ctx.as('ali');
  const v = await alice.post('/api/variants', { base_version_id: 'PV-PRV-2', title: 'PRV procedure - Brazil terminals', region: 'Americas',
    local_modification: 'High-humidity storage', body: 'Variant text', installation_ids: ['I-HAL-2'] });
  assert.equal(v.status, 201);
  const leo = await ctx.as('laila');
  assert.ok((await leo.get('/api/notifications')).body.some((n) => n.type === 'APPROVE_VARIANT'));
  const d = await leo.post(`/api/variants/${v.body.variant_id}/decision`, { approve: true });
  assert.equal(d.body.status, 'approved');
  const gulf = await alice.post('/api/variants', { base_version_id: 'PV-PRV-2', title: 'Gulf variant', region: 'Middle East', body: 'x' });
  const wrong = await leo.post(`/api/variants/${gulf.body.variant_id}/decision`, { approve: true });
  assert.equal(wrong.body.error.code, 'WRONG_REGION');
  const own = await leo.post('/api/variants', { base_version_id: 'PV-PRV-2', title: 'Laila variant', language: 'es', region: 'Americas', body: 'x' });
  assert.equal((await leo.post(`/api/variants/${own.body.variant_id}/decision`, { approve: true })).body.error.code, 'REVIEWER_NOT_INDEPENDENT');
  const badInst = await alice.post('/api/variants', { base_version_id: 'PV-PRV-2', title: 'x', region: 'Americas', body: 'x', installation_ids: ['I-NOPE'] });
  assert.equal(badInst.status, 400);
});

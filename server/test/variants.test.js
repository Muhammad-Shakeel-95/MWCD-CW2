import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const ctx = await setup();

test('Guidance options at an installation list the master and the approved variants that apply there', async () => {
  const raj = await ctx.as('ehsan');
  const o = (await raj.get('/api/guidance-options?installation_id=I-HAL-2')).body;
  assert.equal(o.master.version_id, 'PV-PRV-1');
  assert.equal(o.default_variant_id, 'AV-PRV-PT');
  const none = (await raj.get('/api/guidance-options?installation_id=I-HAL-1')).body;
  assert.equal(none.variants.length, 0, 'the Portuguese variant does not apply at Rotterdam');
});

test('Starting an inspection where a variant applies follows the variant by default; "master" overrides it', async () => {
  const raj = await ctx.as('ehsan');
  const a = await raj.post('/api/inspections', { project_id: 'PRJ-300', installation_id: 'I-HAL-2' });
  assert.equal(a.status, 201);
  assert.equal(a.body.variant_id, 'AV-PRV-PT');
  assert.equal(a.body.variant.title, 'Procedimento de inspecao de valvulas de alivio (PT-BR)');
  assert.equal(a.body.variant.hash_verified, true);
  const b = await raj.post('/api/inspections', { project_id: 'PRJ-300', installation_id: 'I-HAL-2', variant_id: 'master' });
  assert.equal(b.body.variant_id, null);
  const bad = await raj.post('/api/inspections', { project_id: 'PRJ-100', installation_id: 'I-HAL-1', variant_id: 'AV-PRV-PT' });
  assert.equal(bad.body.error.code, 'VARIANT_NOT_APPLICABLE');
});

test('The downloaded guidance package carries the variant; records and signed copies name it', async () => {
  const raj = await ctx.as('ehsan');
  const pkg = await raj.post('/api/guidance/download', { inspection_id: 'INS-2' });
  assert.equal(pkg.body.variant.variant_id, 'AV-PRV-PT');
  const r = await raj.post('/api/submissions', { submission_id: 'SUB-ehsan-var-1', inspection_id: 'INS-2', observations: 'Step 4b drain check done',
    client_signature: 'Chandni Aziz' });
  assert.equal(r.status, 201);
  assert.equal(JSON.parse(r.body.record.signed_copy).variant_id, 'AV-PRV-PT');
});

test('Variant content cannot change after submission (database trigger)', () => {
  assert.throws(() => ctx.db.run("UPDATE approved_variants SET body = 'edited' WHERE variant_id = 'AV-PRV-PT'"), /VERSION_IMMUTABLE/);
});

test('Evidence for an inspection that followed a variant shows the variant, its approver and its hash check', async () => {
  const sean = await ctx.as('saad');
  const e = (await sean.get('/api/evidence/inspections/INS-2')).body;
  const v = e.information_available.variant;
  assert.equal(v.variant_id, 'AV-PRV-PT');
  assert.equal(v.approved_by, 'Laila Farooq');
  assert.equal(v.approved_when_inspection_began, true);
  assert.equal(v.applies_to_installation, true);
  assert.equal(v.hash_verified, true);
});

test('Once the master moves on, the old variant is outdated: new inspections follow the master; active work keeps its variant', async () => {
  const rita = await ctx.as('rabia'), leo = await ctx.as('laila'), kim = await ctx.as('kamran');
  const v2 = (await rita.get('/api/versions/PV-PRV-2')).body;
  await rita.post('/api/versions/PV-PRV-2/reviews', { outcome: 'approved', content_hash: v2.content_hash });
  await leo.post('/api/versions/PV-PRV-2/reviews', { outcome: 'approved', content_hash: v2.content_hash });
  const pub = await kim.post('/api/versions/PV-PRV-2/publish', { publication_type: 'standard' });
  assert.ok(pub.body.affected.some((a) => a.inspection_id === 'INS-2'), 'variant inspections are affected by a new master');
  const raj = await ctx.as('ehsan');
  const o = (await raj.get('/api/guidance-options?installation_id=I-HAL-2')).body;
  assert.equal(o.default_variant_id, null);
  assert.match(o.variants[0].reason, /must be re-adapted/);
  const explicit = await raj.post('/api/inspections', { project_id: 'PRJ-300', installation_id: 'I-HAL-2', variant_id: 'AV-PRV-PT' });
  assert.equal(explicit.body.error.code, 'VARIANT_OUTDATED');
  const pat = await ctx.as('parveen');
  const ins2 = (await pat.get('/api/inspections/INS-2')).body;
  assert.equal(ins2.variant_id, 'AV-PRV-PT');
  assert.equal(ins2.version_id, 'PV-PRV-1');
});

test('A re-adapted variant of the new master is followed by new inspections; a duplicate adaptation is refused', async () => {
  const raj = await ctx.as('ehsan');
  const nv = await raj.post('/api/variants', { base_version_id: 'PV-PRV-2', title: 'PRV (PT-BR) v2', is_translation: true, language: 'pt-BR',
    region: 'Americas', local_modification: 'Step 4b drain check', body: 'Traducao v2', installation_ids: ['I-HAL-2'] });
  const dup = await raj.post('/api/variants', { base_version_id: 'PV-PRV-2', title: 'PRV (PT-BR) v2 again', language: 'pt-BR', region: 'Americas', body: 'x' });
  assert.equal(dup.body.error.code, 'VARIANT_EXISTS');
  const leo = await ctx.as('laila');
  assert.equal((await leo.post(`/api/variants/${nv.body.variant_id}/decision`, { approve: true })).body.status, 'approved');
  const o = (await raj.get('/api/guidance-options?installation_id=I-HAL-2')).body;
  assert.equal(o.default_variant_id, nv.body.variant_id);
  const ins = await raj.post('/api/inspections', { project_id: 'PRJ-300', installation_id: 'I-HAL-2' });
  assert.equal(ins.body.variant_id, nv.body.variant_id);
  assert.equal(ins.body.version_id, 'PV-PRV-2');
});

test('Withdrawing partner material flags the variants built on it and the inspections following them', async () => {
  const paul = await ctx.as('pasha');
  const w = await paul.post('/api/withdrawals', { procedure_id: 'PROC-PRV', reason: 'Commercial decision' });
  const kim = await ctx.as('kamran');
  await kim.post(`/api/withdrawals/${w.body.request_id}/process`, {});
  const raj = await ctx.as('ehsan');
  const list = (await raj.get('/api/inspections')).body;
  const following = list.filter((i) => i.variant_id);
  assert.ok(following.length >= 1);
  assert.ok(following.every((i) => i.is_flagged && /withdrawn partner material/.test(i.flag_reason)));
  const o = (await raj.get('/api/guidance-options?installation_id=I-HAL-2')).body;
  assert.equal(o.variants.length, 0, 'variants awaiting rework are not offered for new work');
});

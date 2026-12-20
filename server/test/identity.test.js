import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const ctx = await setup();

test('Log In returns a token and the user roles', async () => {
  const res = await ctx.request().post('/api/auth/login').send({ email: 'ali@nexus.demo', password: 'password' });
  assert.equal(res.status, 200);
  assert.ok(res.body.token);
  assert.deepEqual(res.body.user.roles, ['author', 'engineer']);
});

test('Wrong password is rejected; after 5 failures the account locks temporarily and Security Staff are alerted', async () => {
  for (let i = 0; i < 5; i++) {
    const r = await ctx.request().post('/api/auth/login').send({ email: 'chirag@nexus.demo', password: 'nope' });
    assert.equal(r.status, 403);
  }
  const r = await ctx.request().post('/api/auth/login').send({ email: 'chirag@nexus.demo', password: 'password' });
  assert.equal(r.body.error.code, 'ACCOUNT_LOCKED');
  const sean = await ctx.as('saad');
  assert.ok((await sean.get('/api/notifications')).body.some((n) => n.type === 'ACCOUNT_LOCKED' && n.entity_id === 'u-chirag'));
  // the lock is temporary: once locked_until has passed, the right password works again
  ctx.db.run("UPDATE users SET locked_until = '2000-01-01T00:00:00.000Z' WHERE user_id = 'u-chirag'");
  const ok = await ctx.request().post('/api/auth/login').send({ email: 'chirag@nexus.demo', password: 'password' });
  assert.equal(ok.status, 200);
});

test('Sources disagree at log-in (Project System member, not on client list): logged and Security told', async () => {
  ctx.db.run("INSERT INTO project_members (project_id, user_id) VALUES ('PRJ-300', 'u-tariq')");
  const r = await ctx.request().post('/api/auth/login').send({ email: 'tariq@nexus.demo', password: 'password' });
  assert.equal(r.status, 200);
  assert.ok(ctx.db.get("SELECT 1 AS ok FROM audit_records WHERE action = 'AUTHORITY_DISCREPANCY' AND entity_id = 'PRJ-300'"));
  const sean = await ctx.as('saad');
  assert.ok((await sean.get('/api/notifications')).body.some((n) => n.type === 'AUTHORITY_DISCREPANCY'));
  ctx.db.run("DELETE FROM project_members WHERE project_id = 'PRJ-300' AND user_id = 'u-tariq'");
});

test('API requires a token', async () => {
  const r = await ctx.request().get('/api/me');
  assert.equal(r.status, 401);
});

test('Verify Current Authority: an HR suspension takes effect immediately on an existing session', async () => {
  const raj = await ctx.as('ehsan');
  assert.equal((await raj.get('/api/me')).status, 200);
  ctx.db.run("UPDATE users SET employment_status = 'suspended' WHERE user_id = 'u-ehsan'");
  const again = await raj.get('/api/me');
  assert.equal(again.status, 403);
  assert.equal(again.body.error.code, 'NO_CURRENT_AUTHORITY');
});

test('Emergency access is refused for someone without current authority', async () => {
  const sue = await ctx.as('saima');
  const r = await sue.post('/api/emergency-access', { granted_to: 'u-ehsan', project_id: 'PRJ-100', reason: 'x', hours: 2 });
  assert.equal(r.body.error.code, 'NO_CURRENT_AUTHORITY');
  ctx.db.run("UPDATE users SET employment_status = 'employed' WHERE user_id = 'u-ehsan'");
});

test('Duplicate staff identifier from an acquired office is linked to one person', async () => {
  const sean = await ctx.as('saad');
  const r = await sean.post('/api/identifiers/link', { identifier: 'OSL-00999', user_id: 'u-tariq', issued_by: 'OSL (pre-acquisition)' });
  assert.ok(r.body.some((i) => i.identifier === 'OSL-00999'));
  const pat = await ctx.as('parveen');
  const m = await pat.put('/api/projects/PRJ-100/members/u-tariq', { active: true });
  assert.ok(m.body.some((x) => x.user_id === 'u-tariq' && x.active));
});
test('Not on the client list -> no project authority; emergency access grants time-limited access and is logged', async () => {
  const tara = await ctx.as('tariq');
  const before = await tara.get('/api/projects/PRJ-100/authority');
  assert.equal(before.body.allowed, false);
  assert.match(before.body.reasons.join(), /authorised personnel/);
  const sue = await ctx.as('saima');
  const g = await sue.post('/api/emergency-access', { granted_to: 'u-tariq', project_id: 'PRJ-100', reason: 'Urgent leak check during service interruption', hours: 4 });
  assert.equal(g.status, 201);
  const after = await tara.get('/api/projects/PRJ-100/authority');
  assert.equal(after.body.allowed, true);
  assert.equal(after.body.emergency, true);
  const sean = await ctx.as('saad');
  const task = (await sean.get('/api/notifications')).body.find((n) => n.type === 'REVIEW_EMERGENCY_ACCESS' && n.entity_id === g.body.grant_id);
  assert.equal(task.task_status, 'open');
  const rev = await sean.post(`/api/emergency-access/${g.body.grant_id}/review`, { note: 'Justified' });
  assert.equal(rev.body.is_reviewed, 1);
  const closed = (await sean.get('/api/notifications')).body.find((n) => n.notification_id === task.notification_id);
  assert.equal(closed.task_status, 'done');
  const audit = await sean.get('/api/audit');
  assert.ok(audit.body.some((a) => a.action === 'GRANT_EMERGENCY_ACCESS'));
});

test('Emergency access longer than 24h is refused; only supervisors can grant', async () => {
  const sue = await ctx.as('saima');
  const r = await sue.post('/api/emergency-access', { granted_to: 'u-tariq', project_id: 'PRJ-100', reason: 'x', hours: 48 });
  assert.equal(r.body.error.code, 'INVALID_DURATION');
  const pat = await ctx.as('parveen');
  const r2 = await pat.post('/api/emergency-access', { granted_to: 'u-tariq', project_id: 'PRJ-100', reason: 'x' });
  assert.equal(r2.status, 403);
});

test('Emergency access can be revoked before it expires', async () => {
  const sue = await ctx.as('saima');
  const g = await sue.post('/api/emergency-access', { granted_to: 'u-tariq', project_id: 'PRJ-100', reason: 'Short check', hours: 2 });
  const r = await sue.post(`/api/emergency-access/${g.body.grant_id}/revoke`);
  assert.equal(r.status, 200);
  assert.equal((await sue.post(`/api/emergency-access/${g.body.grant_id}/revoke`)).body.error.code, 'ALREADY_EXPIRED');
});

test('A client sees only its own list of authorised personnel', async () => {
  const cara = await ctx.as('chandni');
  assert.ok((await cara.get('/api/clients/C-HAL/authorised-personnel')).body.some((p) => p.user_id === 'u-ali'));
  assert.equal((await cara.get('/api/clients/C-COR/authorised-personnel')).status, 403);
});
test('Audit log is append-only at database level', () => {
  assert.throws(() => ctx.db.run('DELETE FROM audit_records'), /AUDIT_APPEND_ONLY/);
  assert.throws(() => ctx.db.run("UPDATE audit_records SET action = 'x'"), /AUDIT_APPEND_ONLY/);
});

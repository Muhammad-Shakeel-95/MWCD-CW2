import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const ctx = await setup();

test('A submitted revision notifies independent reviewers only (not the contributors)', async () => {
  const alice = await ctx.as('ali');
  const v = await alice.post('/api/procedures/PROC-PRV/versions', { title: 'Pressure Relief Valve Inspection Procedure',
    sections: [{ from_section_id: 'SEC-2-1', body: 'Scope (rev)' }, { from_section_id: 'SEC-2-2' }, { from_section_id: 'SEC-2-3' }] });
  const rita = await ctx.as('rabia'), rob = await ctx.as('rizwan');
  assert.ok((await rita.get('/api/notifications')).body.some((n) => n.type === 'REVIEW_REVISION' && n.entity_id === v.body.version_id));
  assert.ok(!(await rob.get('/api/notifications')).body.some((n) => n.type === 'REVIEW_REVISION' && n.entity_id === v.body.version_id),
    'Rizwan contributed the carried-over bench-test section, so he is not asked to review');
});

test('Counts, mark read, mark all read', async () => {
  const rita = await ctx.as('rabia');
  const before = (await rita.get('/api/notifications/counts')).body;
  assert.ok(before.unread >= 1 && before.open_tasks >= 1);
  const n = (await rita.get('/api/notifications')).body[0];
  const read = await rita.post(`/api/notifications/${n.notification_id}/read`);
  assert.ok(read.body.read_at);
  const all = await rita.post('/api/notifications/read-all');
  assert.equal(all.body.unread, 0);
});

test('Tasks can be ticked off; other people\'s notifications cannot be touched', async () => {
  const rita = await ctx.as('rabia');
  const task = (await rita.get('/api/notifications')).body.find((n) => n.is_task && n.task_status === 'open');
  const done = await rita.post(`/api/notifications/${task.notification_id}/done`);
  assert.equal(done.body.task_status, 'done');
  const pat = await ctx.as('parveen');
  assert.equal((await pat.post(`/api/notifications/${task.notification_id}/read`)).status, 403);
});

test('Withdrawal request creates a task for Knowledge Stewards', async () => {
  const paul = await ctx.as('pasha');
  const w = await paul.post('/api/withdrawals', { procedure_id: 'PROC-PRV', reason: 'test' });
  const kim = await ctx.as('kamran');
  assert.ok((await kim.get('/api/notifications')).body.some((n) => n.type === 'PROCESS_WITHDRAWAL' && n.entity_id === w.body.request_id));
});

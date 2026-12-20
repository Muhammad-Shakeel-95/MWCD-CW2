// Device-side storage for offline field work: downloaded guidance packages and an outbox of submissions.
// Each submission gets its ID on the device, so a resend after an uncertain connection is recognised by the server.
import { api } from './api.js';

const K = { outbox: 'nexus.outbox', sent: 'nexus.sent', rejected: 'nexus.rejected', pkgs: 'nexus.packages', offline: 'nexus.simulateOffline', updates: 'nexus.updates' };
// Each person gets their own "device": in a one-browser demo, Ali's offline outbox is not shared with Ehsan.
let owner = 'anon';
export const setDeviceOwner = (userId) => { owner = userId || 'anon'; };
const key = (k) => `${k}.${owner}`;
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(key(k)) || JSON.stringify(d)); } catch { return d; } };
const write = (k, v) => { localStorage.setItem(key(k), JSON.stringify(v)); window.dispatchEvent(new Event('nexus:outbox')); };

export const isOffline = () => read(K.offline, false) || !navigator.onLine;
export const simulatedOffline = () => read(K.offline, false);
export function setSimulatedOffline(v) {
  write(K.offline, v);
  if (!v) autoSync();               // "reconnecting" sends the outbox
}

export const packages = () => read(K.pkgs, {});
export const savePackage = (p) => write(K.pkgs, { ...packages(), [p.inspection_id]: p });

export const outbox = () => read(K.outbox, []);
export const sent = () => read(K.sent, []);
export const rejected = () => read(K.rejected, []);
export const lastUpdates = () => read(K.updates, []);

export function queueRecord(userId, body) {
  const submission_id = `SUB-${userId.replace('u-', '')}-${Date.now().toString(36)}`;
  const item = { submission_id, ...body, recorded_at: new Date().toISOString(), queued_at: new Date().toISOString() };
  write(K.outbox, [...outbox(), item]);
  if (!isOffline()) autoSync();
  return item;
}

let syncing = null;
/**
 * Sends every queued item. Items whose result is unknown (no connection) stay queued; items the server rejects
 * are kept on the device as "rejected" with the reason, never silently deleted.
 */
export function syncOutbox() {
  if (syncing) return syncing;
  syncing = (async () => {
    const results = [];
    const remaining = [];
    const notices = [];
    const batch = outbox();
    for (const item of batch) {
      try {
        const r = await api.post('/submissions', { ...item, sent_date: new Date().toISOString() });
        results.push({ submission_id: item.submission_id, ok: true, duplicate: r.duplicate, flags: r.flags || [], record_id: r.record.record_id });
        write(K.sent, [{ ...item, record_id: r.record.record_id, flags: r.flags || [], sent_at: new Date().toISOString() }, ...sent()]);
        (r.updates?.notices || []).forEach((n) => notices.push(n));
      } catch (e) {
        if (e.status && e.status < 500) {
          results.push({ submission_id: item.submission_id, ok: false, error: e.message, code: e.code });
          write(K.rejected, [{ ...item, error: e.message, code: e.code, rejected_at: new Date().toISOString() }, ...rejected()]);
        } else {
          remaining.push(item);
          results.push({ submission_id: item.submission_id, ok: false, error: 'No connection, kept in outbox' });
        }
      }
    }
    // keep items queued while this sync was running
    const inBatch = new Set(batch.map((i) => i.submission_id));
    write(K.outbox, [...remaining, ...outbox().filter((i) => !inBatch.has(i.submission_id))]);
    if (notices.length) write(K.updates, notices);
    return results;
  })().finally(() => { syncing = null; });
  return syncing;
}

function autoSync() {
  if (!isOffline() && outbox().length) syncOutbox().catch(() => {});
}
window.addEventListener('online', autoSync);

/** Move a rejected item back into the outbox (after fixing the cause), or discard it. */
export function retryRejected(submissionId) {
  const item = rejected().find((r) => r.submission_id === submissionId);
  if (!item) return;
  const { error, code, rejected_at, ...clean } = item;
  write(K.rejected, rejected().filter((r) => r.submission_id !== submissionId));
  write(K.outbox, [...outbox(), clean]);
}
export const discardRejected = (submissionId) => write(K.rejected, rejected().filter((r) => r.submission_id !== submissionId));

/** Resend an already-sent item (as an engineer would when unsure whether it arrived). */
export const resend = (item) => api.post('/submissions', { ...item, sent_date: new Date().toISOString() });

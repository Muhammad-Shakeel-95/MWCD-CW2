// Notifications component: tells people that something needs their attention.
// Phase 1 (this release): in-app notifications and tasks, stored in Nexus and shown under the bell.
// Phase 2 (planned, see docs/notifications-plan.md): the same events also delivered by email / push through an outbox.
import { newId, notFound, forbidden, conflict } from '../../util.js';

/**
 * Sends one notification to each user (duplicates removed, the actor is never notified about their own action).
 * opts: { type, title, body, entity_type, entity_id, link, task: true|false, due_date, exclude }
 */
export function notify(db, userIds, opts) {
  const ids = [...new Set((userIds || []).filter(Boolean))].filter((u) => u !== opts.exclude);
  for (const user_id of ids) {
    db.run(`INSERT INTO notifications (notification_id, user_id, type, title, body, entity_type, entity_id, link, is_task, task_status, due_date)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      newId('NTF'), user_id, opts.type, opts.title, opts.body || null, opts.entity_type || null, opts.entity_id || null,
      opts.link || null, opts.task ? 1 : 0, opts.task ? 'open' : null, opts.due_date || null);
  }
  return ids.length;
}

export const usersWithRole = (db, role) =>
  db.all('SELECT user_id FROM user_roles WHERE role = ?', role).map((r) => r.user_id);
export const projectManagerOf = (db, projectId) =>
  db.get('SELECT manager_id FROM projects WHERE project_id = ?', projectId)?.manager_id;
export const clientUsersOf = (db, projectId) =>
  db.all('SELECT u.user_id FROM users u JOIN projects p ON p.client_id = u.client_id WHERE p.project_id = ?', projectId).map((r) => r.user_id);

/** Closes open tasks of a type about an entity (e.g. once the PM has evaluated the effect). */
export function closeTasks(db, type, entityId, status = 'done') {
  db.run(`UPDATE notifications SET task_status = ?, read_at = COALESCE(read_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
          WHERE type = ? AND entity_id = ? AND is_task = 1 AND task_status = 'open'`, status, type, entityId);
}

export function listMine(db, user, { unreadOnly = false } = {}) {
  return db.all(`SELECT * FROM notifications WHERE user_id = ? ${unreadOnly ? 'AND read_at IS NULL' : ''}
                 ORDER BY (is_task = 1 AND task_status = 'open') DESC, created_at DESC LIMIT 200`, user.user_id);
}

export function counts(db, user) {
  return db.get(`SELECT SUM(read_at IS NULL) AS unread, SUM(is_task = 1 AND task_status = 'open') AS open_tasks
                 FROM notifications WHERE user_id = ?`, user.user_id);
}

function own(db, user, id) {
  const n = db.get('SELECT * FROM notifications WHERE notification_id = ?', id);
  if (!n) throw notFound('Notification');
  if (n.user_id !== user.user_id) throw forbidden('NOT_YOURS', 'This notification belongs to someone else');
  return n;
}

export function markRead(db, user, id) {
  own(db, user, id);
  db.run("UPDATE notifications SET read_at = COALESCE(read_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE notification_id = ?", id);
  return db.get('SELECT * FROM notifications WHERE notification_id = ?', id);
}

export function markAllRead(db, user) {
  db.run("UPDATE notifications SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ? AND read_at IS NULL", user.user_id);
  return counts(db, user);
}

/** Simple tasks (e.g. "publish this revision") can be ticked off by hand; workflow tasks close themselves. */
export function completeTask(db, user, id) {
  const n = own(db, user, id);
  if (!n.is_task) throw conflict('NOT_A_TASK', 'This notification is not a task');
  db.run("UPDATE notifications SET task_status = 'done', read_at = COALESCE(read_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE notification_id = ?", id);
  return db.get('SELECT * FROM notifications WHERE notification_id = ?', id);
}

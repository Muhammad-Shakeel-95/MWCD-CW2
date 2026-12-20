// Audit component: append-only audit log and retention policies.
import { notFound } from '../../util.js';

export function logAudit(db, userId, action, entityType, entityId, details = '') {
  db.run('INSERT INTO audit_records (user_id, action, entity_type, entity_id, details) VALUES (?,?,?,?,?)',
    userId ?? null, action, entityType, entityId ?? null, typeof details === 'string' ? details : JSON.stringify(details));
}

export function auditFor(db, entityType, entityId) {
  return db.all(`SELECT a.*, u.name AS user_name FROM audit_records a LEFT JOIN users u ON u.user_id = a.user_id
                 WHERE a.entity_type = ? AND a.entity_id = ? ORDER BY a.timestamp, a.audit_id`, entityType, entityId);
}

export function getRetentionPolicy(db, recordType) {
  const p = db.get('SELECT * FROM retention_policies WHERE record_type = ?', recordType);
  if (!p) throw notFound('Retention policy');
  return p;
}

export function recentAudit(db, limit = 100) {
  return db.all(`SELECT a.*, u.name AS user_name FROM audit_records a LEFT JOIN users u ON u.user_id = a.user_id
                 ORDER BY a.audit_id DESC LIMIT ?`, limit);
}

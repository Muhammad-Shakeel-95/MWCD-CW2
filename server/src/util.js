import crypto from 'node:crypto';

/** Business-rule violation -> HTTP error with a stable code the UI can show. */
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const badRequest = (code, msg, d) => new AppError(400, code, msg, d);
export const forbidden = (code, msg, d) => new AppError(403, code, msg, d);
export const notFound = (what) => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code, msg, d) => new AppError(409, code, msg, d);

export const newId = (prefix) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
export const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

/** Content hash of a procedure version = hash of its title and ordered sections. */
export function versionHash(title, sections) {
  // Owner, usage restriction, appendix flag and contributor are part of the content: changing any of them changes the hash.
  const canon = JSON.stringify({ title, sections: sections.map((s) => [s.seq, s.title, s.body, s.owner_type,
    s.owner_partner_id ?? null, s.owner_client_id ?? null, s.usage_restriction ?? null, s.is_appendix ? 1 : 0, s.contributed_by]) });
  return sha256(canon);
}

/** Content hash of an approved variant (a kind of procedure version). */
export function variantHash(v) {
  return sha256(JSON.stringify([v.base_version_id, v.title, v.body, v.local_modification ?? null, v.language ?? null, v.region ?? null]));
}

/** Today's date (YYYY-MM-DD); can be pinned with NEXUS_TODAY for demos/tests. */
export const today = () => process.env.NEXUS_TODAY || new Date().toISOString().slice(0, 10);
export const nowIso = () => new Date().toISOString();

export function datesBetween(start, end) {
  const out = [];
  const d = new Date(start + 'T00:00:00Z');
  const e = new Date(end + 'T00:00:00Z');
  while (d <= e) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Wraps an async/sync route handler so thrown errors reach the error middleware. */
export const h = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) {
    next(e);
  }
};

/** Converts SQLite trigger RAISE messages ("CODE: text") into AppErrors. */
export function fromDbError(e) {
  const m = /^([A-Z_]+): (.*)$/.exec(e?.message || '');
  if (m && ['RESERVATION_CONFLICT', 'VERSION_IMMUTABLE', 'SIGNED_COPY_IMMUTABLE', 'AUDIT_APPEND_ONLY'].includes(m[1])) {
    return conflict(m[1], m[2]);
  }
  return e;
}

// Authentication (JWT) and role-based authorisation middleware.
import jwt from 'jsonwebtoken';
import { forbidden, AppError } from './util.js';
import { getUser, currentAuthority } from './components/identity/service.js';

const SECRET = process.env.NEXUS_SECRET || 'asterion-nexus-dev-secret';
const TTL = '8h';

export const issueToken = (user) => jwt.sign({ sub: user.user_id }, SECRET, { expiresIn: TTL });

/** Loads the user on every request and re-verifies current authority, so revocations apply immediately. */
export const authenticate = (db) => (req, res, next) => {
  const hdr = req.headers.authorization || '';
  const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
  if (!token) return next(new AppError(401, 'NOT_LOGGED_IN', 'Please log in'));
  let payload;
  try {
    payload = jwt.verify(token, SECRET);
  } catch {
    return next(new AppError(401, 'SESSION_EXPIRED', 'Session expired, please log in again'));
  }
  const user = getUser(db, payload.sub);
  if (!user) return next(new AppError(401, 'NOT_LOGGED_IN', 'Unknown user'));
  const auth = currentAuthority(db, user);
  if (!auth.allowed) return next(forbidden('NO_CURRENT_AUTHORITY', 'Access denied: your authority is not current', auth.reasons));
  req.user = user;
  next();
};

export const hasRole = (user, ...roles) => user.roles.some((r) => roles.includes(r));

export const requireRole = (...roles) => (req, res, next) =>
  hasRole(req.user, ...roles) ? next() : next(forbidden('ROLE_REQUIRED', `Requires role: ${roles.join(' or ')}`));

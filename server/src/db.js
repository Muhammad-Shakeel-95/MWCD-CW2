// Database access layer: a thin wrapper around Node's built-in SQLite driver.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { seed } from '../db/seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA_FILE = path.join(here, '..', 'db', 'schema.sql');
export const DEFAULT_DB_FILE = path.join(here, '..', 'data', 'nexus.db');

/** Bump when schema.sql changes; an older local database is kept as .bak and recreated from the demo data. */
export const SCHEMA_VERSION = 4;

/** Opens (and if new, creates + seeds) the database. Use ':memory:' for tests. */
export function openDb(file = DEFAULT_DB_FILE, { seedData = true } = {}) {
  if (file !== ':memory:' && existsSync(file)) {
    const probe = new DatabaseSync(file);
    const version = probe.prepare('PRAGMA user_version').get().user_version;
    probe.close();
    if (version < SCHEMA_VERSION) {
      const bak = `${file}.v${version}.bak`;
      renameSync(file, bak);
      console.log(`Database schema v${version} is older than v${SCHEMA_VERSION}: kept it as ${bak} and created a new one from the demo data.`);
    }
  }
  const isNew = file === ':memory:' || !existsSync(file);
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA foreign_keys = ON;');
  const db = wrap(raw);
  if (isNew) {
    raw.exec(readFileSync(SCHEMA_FILE, 'utf8'));
    raw.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    if (seedData) seed(db);
  }
  return db;
}

function wrap(raw) {
  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) { s = raw.prepare(sql); cache.set(sql, s); }
    return s;
  };
  const clean = (row) => (row ? { ...row } : row);
  let depth = 0;
  return {
    raw,
    all: (sql, ...p) => stmt(sql).all(...p).map(clean),
    get: (sql, ...p) => clean(stmt(sql).get(...p)),
    run: (sql, ...p) => stmt(sql).run(...p),
    exec: (sql) => raw.exec(sql),
    /** Runs fn inside a transaction (nested calls join the outer one). */
    tx(fn) {
      if (depth > 0) return fn();
      depth++;
      raw.exec('BEGIN IMMEDIATE');
      try {
        const r = fn();
        raw.exec('COMMIT');
        return r;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
    close: () => raw.close(),
  };
}

// Deletes the local database so the next start recreates it from schema.sql + seed.js.
import { rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { openDb, DEFAULT_DB_FILE } from './db.js';

for (const ext of ['', '-wal', '-shm']) rmSync(DEFAULT_DB_FILE + ext, { force: true });
mkdirSync(path.dirname(DEFAULT_DB_FILE), { recursive: true });
openDb(DEFAULT_DB_FILE).close();
console.log('Database recreated:', DEFAULT_DB_FILE);

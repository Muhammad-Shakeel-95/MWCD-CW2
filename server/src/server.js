// Entry point: opens the SQLite database (creating and seeding it on first run) and starts the REST API.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { openDb, DEFAULT_DB_FILE } from './db.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT) || 4000;
mkdirSync(path.dirname(DEFAULT_DB_FILE), { recursive: true });
const db = openDb(process.env.NEXUS_DB || DEFAULT_DB_FILE);
createApp(db).listen(PORT, () => console.log(`Asterion Nexus API on http://localhost:${PORT}/api`));

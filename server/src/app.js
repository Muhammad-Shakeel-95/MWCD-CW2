// Composes the business components into one REST API.
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authenticate } from './auth.js';
import { AppError, fromDbError } from './util.js';
import * as identity from './components/identity/routes.js';
import * as knowledge from './components/knowledge/routes.js';
import * as projects from './components/projects/routes.js';
import * as assignment from './components/assignment/routes.js';
import * as inspection from './components/inspection/routes.js';
import * as audit from './components/audit/routes.js';
import * as notifications from './components/notifications/routes.js';

export function createApp(db) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true, service: 'asterion-nexus' }));
  app.use('/api', identity.publicRoutes(db));
  app.use('/api', authenticate(db));
  app.use('/api', identity.routes(db));
  app.use('/api', knowledge.routes(db));
  app.use('/api', projects.routes(db));
  app.use('/api', assignment.routes(db));
  app.use('/api', inspection.routes(db));
  app.use('/api', audit.routes(db));
  app.use('/api', notifications.routes(db));
  app.use('/api', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: `No endpoint ${req.method} ${req.path}` } }));

  // Serve the built React client (production deployment on one port), if it has been built.
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const e = fromDbError(err);
    if (e instanceof AppError) return res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details } });
    if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed JSON body' } });
    console.error(e);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Unexpected server error' } });
  });
  return app;
}

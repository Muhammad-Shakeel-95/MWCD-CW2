import request from 'supertest';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

process.env.NEXUS_TODAY = '2026-11-21';

/** Fresh in-memory database + app per test file; `as(email)` returns a request helper logged in as that user. */
export async function setup() {
  const db = openDb(':memory:');
  const app = createApp(db);
  const tokens = {};
  async function as(who) {
    const email = who.includes('@') ? who : `${who}@nexus.demo`;
    if (!tokens[email]) {
      const res = await request(app).post('/api/auth/login').send({ email, password: 'password' });
      if (res.status !== 200) throw new Error(`login ${email} failed: ${JSON.stringify(res.body)}`);
      tokens[email] = res.body.token;
    }
    const t = tokens[email];
    return {
      get: (url) => request(app).get(url).set('Authorization', `Bearer ${t}`),
      post: (url, body = {}) => request(app).post(url).set('Authorization', `Bearer ${t}`).send(body),
      patch: (url, body = {}) => request(app).patch(url).set('Authorization', `Bearer ${t}`).send(body),
      put: (url, body = {}) => request(app).put(url).set('Authorization', `Bearer ${t}`).send(body),
      delete: (url) => request(app).delete(url).set('Authorization', `Bearer ${t}`),
    };
  }
  return { db, app, as, request: () => request(app) };
}

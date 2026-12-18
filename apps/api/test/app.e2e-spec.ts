import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { freshDb, startApp } from './helpers.js';

describe('API (e2e)', () => {
  let app: INestApplication;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const t = await freshDb('lupa_test_app');
    app = await startApp(t.url);
    close = () => t.pool.end();
  });
  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it('GET /health is public', () => request(app.getHttpServer()).get('/health').expect(200).expect({ ok: true }));
  it('everything else needs a session', () => request(app.getHttpServer()).get('/clients').expect(401));
});

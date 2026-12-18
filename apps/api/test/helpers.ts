import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import pg from 'pg';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { AppModule } from '../src/app.module.js';
import { validationPipe } from '../src/common/common.js';

const ADMIN = process.env.TEST_ADMIN_URL ?? 'postgres://lupa:lupa_dev@localhost:5433/postgres';
export const ORIGIN = process.env.WEB_URL ?? 'http://localhost:3000';

/** A fresh, migrated database for one test file. Never the development database. */
export async function freshDb(name: string) {
  if (!/^lupa_test_[a-z0-9_]+$/.test(name)) throw new Error('Test databases are named lupa_test_*');
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()', [name]);
  await admin.query(`drop database if exists ${name}`);
  await admin.query(`create database ${name} encoding 'UTF8' lc_collate 'C' lc_ctype 'C' template template0`);
  await admin.end();
  const url = ADMIN.replace(/\/[^/]*$/, `/${name}`);
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, '../drizzle') });
  return { url, pool, db };
}

export async function startApp(databaseUrl: string): Promise<INestApplication> {
  process.env.DATABASE_URL = databaseUrl;
  process.env.TOTP_ENCRYPTION_KEY ??= 'a'.repeat(64);
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication({ logger: ['error'] });
  app.useGlobalPipes(validationPipe);
  await app.init();
  return app;
}

/** Signed-in client: every request carries the session cookie and the web app's origin. */
export async function signIn(app: INestApplication, email: string, password: string) {
  const server = app.getHttpServer();
  const r = await request(server).post('/auth/sign-in').set('Origin', ORIGIN).send({ email, password });
  if (r.status !== 200) throw new Error(`sign-in ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  // The session cookie is __Host- and Secure, which supertest will not replay over plain HTTP: send it by hand.
  const cookie = ([] as string[]).concat(r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  type Req = ReturnType<ReturnType<typeof request>['get']>;
  const wrap = (fn: (url: string) => Req) => (url: string, company?: string) => {
    const req = fn(url).set('Origin', ORIGIN).set('Cookie', cookie);
    return company ? req.set('X-Company', company) : req;
  };
  return {
    get: wrap((u) => request(server).get(u)),
    post: wrap((u) => request(server).post(u)),
    patch: wrap((u) => request(server).patch(u)),
    put: wrap((u) => request(server).put(u)),
    del: wrap((u) => request(server).delete(u)),
  };
}

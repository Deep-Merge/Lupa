/** Local only: applies SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD from .env to the existing test accounts, keeping all data. */
import { PasswordHasher } from '@nestjs/authentication';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as s from './schema.js';

const email = process.env.SEED_ADMIN_EMAIL!.toLowerCase();
const pass = process.env.SEED_ADMIN_PASSWORD!;
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema: s });
const hash = await new PasswordHasher().hash(pass);
const [dir] = await db.select().from(s.users).where(eq(s.users.role, 'DIRECTOR')).limit(1);
await db.update(s.users).set({ email }).where(eq(s.users.id, dir.id));
const updated = await db.update(s.users).set({ passwordHash: hash })
  .where(inArray(s.users.email, [email, 'finanzas@lupa.test', 'equipo@lupa.test', 'lider@lupa.test', 'comercial@lupa.test', 'auditoria@lupa.test', 'nexo@lupa.test'])).returning({ email: s.users.email });
await db.delete(s.sessions);
console.log('Updated:', updated.map((u) => u.email).join(', '), '· all sessions signed out');
await pool.end();

// Local PostgreSQL for development (no Docker needed). Data lives in .data/pg.
// Started through pg_ctl, which drops administrator rights on Windows as PostgreSQL requires.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = path.join(root, '.data', 'pg');
const bin = path.join(root, 'node_modules', '@embedded-postgres', process.platform === 'win32' ? 'windows-x64' : process.platform + '-' + process.arch, 'native', 'bin');
const ctl = (...a) => execFileSync(path.join(bin, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl'), a, { stdio: 'ignore' });
const cmd = process.argv[2] ?? 'start';

if (cmd === 'stop') { ctl('stop', '-D', dir, '-m', 'fast'); process.exit(0); }

if (!existsSync(dir)) {
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'lupa', password: 'lupa_dev', port: 5433, persistent: true });
  await pg.initialise();
}
try { ctl('status', '-D', dir); console.log('Already running'); }
catch { ctl('start', '-D', dir, '-o', '-p 5433', '-l', path.join(root, '.data', 'pg.log'), '-w'); }

const pgLib = (await import('pg')).default;
const c = new pgLib.Client({ host: 'localhost', port: 5433, user: 'lupa', password: 'lupa_dev', database: 'postgres' });
await c.connect();
const { rowCount } = await c.query("select 1 from pg_database where datname='lupa'");
if (!rowCount) await c.query('create database lupa');
await c.end();
console.log('PostgreSQL ready on postgres://lupa:lupa_dev@localhost:5433/lupa');

/**
 * Stripe events already handled (migration 20261228000000): only the Worker (service role) may ask
 * or record, a record is kept once, and records older than 30 days are cleared.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ADMIN_URL = process.env.DATABASE_URL;
if (!ADMIN_URL) throw new Error('Set DATABASE_URL to a Postgres server to run the database tests (see README).');

const dbName = `bm_stripe_events_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
let admin: pg.Client;
let db: pg.Client;

const root = join(__dirname, '..');
const sqlFiles = [
  join(root, 'tests', 'supabase-shim.sql'),
  ...readdirSync(join(root, 'migrations'))
    .sort()
    .map((f) => join(root, 'migrations', f)),
];

beforeAll(async () => {
  admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${dbName}`;
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  for (const f of sqlFiles) await db.query(readFileSync(f, 'utf8'));
});

afterAll(async () => {
  await db?.end();
  await admin?.query(`drop database if exists ${dbName}`);
  await admin?.end();
});

async function as(role: 'service_role' | 'authenticated' | 'anon', sql: string, params: unknown[] = []) {
  await db.query('begin');
  try {
    await db.query(`set local role ${role}`);
    const r = await db.query(sql, params);
    await db.query('commit');
    return r.rows;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}

const handled = (id: string) =>
  as('service_role', 'select public.stripe_event_handled($1) as h', [id]).then((r) => r[0].h as boolean);
const mark = (id: string) => as('service_role', 'select public.mark_stripe_event_handled($1)', [id]);

describe('Stripe events already handled', () => {
  it('answers no until the event is recorded, then yes, keeping one row however often it is recorded', async () => {
    expect(await handled('evt_1')).toBe(false);
    await mark('evt_1');
    await mark('evt_1');
    expect(await handled('evt_1')).toBe(true);
    expect(await handled('evt_2')).toBe(false);
    const rows = await db.query("select count(*)::int as n from public.stripe_events where id = 'evt_1'");
    expect(rows.rows[0].n).toBe(1);
  });

  it('clears records older than 30 days when a new one is recorded', async () => {
    await db.query("insert into public.stripe_events (id, handled_at) values ('evt_old', now() - interval '31 days')");
    await mark('evt_new');
    expect(await handled('evt_old')).toBe(false);
    expect(await handled('evt_new')).toBe(true);
  });

  it('is closed to signed-in people and visitors', async () => {
    for (const role of ['authenticated', 'anon'] as const) {
      await expect(as(role, "select public.stripe_event_handled('evt_1')")).rejects.toThrow(/permission denied/);
      await expect(as(role, "select public.mark_stripe_event_handled('evt_x')")).rejects.toThrow(/permission denied/);
      await expect(as(role, 'select * from public.stripe_events')).rejects.toThrow(/permission denied/);
    }
  });
});

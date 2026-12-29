/**
 * White-label branding (migration 20261208010000): only admins turn white-label on, only the
 * account lead (or an admin) changes branding and only while it's on, everyone in the company can
 * read it, and logo files can only go into the company's own folder.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const ADMIN_URL = process.env.DATABASE_URL;
if (!ADMIN_URL) throw new Error('Set DATABASE_URL to a Postgres server to run the database tests (see README).');

const dbName = `bm_brand_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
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

async function as<T extends pg.QueryResultRow = Record<string, unknown>>(
  who: string | null,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  await db.query('begin');
  try {
    await db.query(`set local role ${who ? 'authenticated' : 'anon'}`);
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who ?? '']);
    const r = await db.query<T>(sql, params);
    await db.query('commit');
    return r.rows;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}

async function user(email: string): Promise<string> {
  const r = await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [email]);
  return r.rows[0].id;
}

const HASH = 'a'.repeat(64);
const save = (who: string, company: string, logo: string | null = null, brand: string | null = '#0F766E') =>
  as(who, `select public.set_company_branding($1, 'Company', $2, null, $3, '#134e4a')`, [company, logo, brand]);
const addFile = (who: string, name: string) =>
  as(who, `insert into storage.objects (bucket_id, name) values ('brand-assets', $1)`, [name]);

let seq = 0;
let w: {
  staff: string;
  lead: string;
  regional: string;
  employee: string;
  outsider: string;
  company: string;
  startedOn: boolean;
};

beforeEach(async () => {
  seq++;
  const staff = await user(`staff${seq}@bergeronmaps.test`);
  await db.query('insert into platform_admins (email) values ($1)', [`staff${seq}@bergeronmaps.test`]);
  const leadEmail = `lead${seq}@company.test`;
  const lead = await user(leadEmail);
  const regional = await user(`regional${seq}@company.test`);
  const employee = await user(`valet${seq}@company.test`);
  const outsider = await user(`outsider${seq}@other.test`);
  const [{ setup_company: company }] = await as<{ setup_company: string }>(
    staff,
    `select public.setup_company('Company ${seq}', 'Site A', '100 Main St', $1, 3)`,
    [leadEmail],
  );
  await as(lead, `select public.add_member($1, $2, 'manager')`, [company, `regional${seq}@company.test`]);
  await as(lead, `select public.add_member($1, $2, 'employee')`, [company, `valet${seq}@company.test`]);
  // White-label comes with the product (migration 20261229030000), so a new company starts with it
  // on. The tests below start from off to check what the switch still does.
  const [{ enabled: startedOn }] = (
    await db.query<{ enabled: boolean }>('select enabled from company_branding where company_id = $1', [company])
  ).rows;
  await as(staff, 'select public.admin_set_white_label($1, false)', [company]);
  w = { staff, lead, regional, employee, outsider, company, startedOn };
});

describe('white-label comes with the product (migration 20261229030000)', () => {
  it('a new company starts with it on', () => {
    expect(w.startedOn).toBe(true);
  });
});

describe('turning white-label on', () => {
  it('only an admin can turn it on or off', async () => {
    await expect(as(w.lead, 'select public.admin_set_white_label($1, true)', [w.company])).rejects.toThrow(
      /Only Bergeron Maps/,
    );
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    const rows = await as<{ enabled: boolean }>(w.lead, 'select enabled from company_branding where company_id = $1', [
      w.company,
    ]);
    expect(rows).toEqual([{ enabled: true }]);
  });

  it('nobody can write the table directly', async () => {
    await expect(
      as(w.lead, 'insert into company_branding (company_id, enabled) values ($1, true)', [w.company]),
    ).rejects.toThrow();
    await as(w.staff, 'select public.admin_set_white_label($1, false)', [w.company]);
    await expect(
      as(w.lead, 'update company_branding set enabled = true where company_id = $1', [w.company]),
    ).rejects.toThrow();
  });
});

describe('saving branding', () => {
  it('is refused before white-label is on, even for the account lead', async () => {
    await expect(save(w.lead, w.company)).rejects.toThrow(/account lead/);
  });

  it('the account lead saves it once on, and colors are stored in lower case', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await save(w.lead, w.company, `${w.company}/logo-${HASH}.png`);
    const [row] = await as<{ display_name: string; brand_color: string; logo_path: string }>(
      w.employee,
      'select display_name, brand_color, logo_path from company_branding where company_id = $1',
      [w.company],
    );
    expect(row).toEqual({
      display_name: 'Company',
      brand_color: '#0f766e',
      logo_path: `${w.company}/logo-${HASH}.png`,
    });
  });

  it('regional managers, employees and outsiders cannot change it', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    for (const who of [w.regional, w.employee, w.outsider]) await expect(save(who, w.company)).rejects.toThrow();
  });

  it('outsiders cannot read another company’s branding', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    expect(await as(w.outsider, 'select * from company_branding where company_id = $1', [w.company])).toEqual([]);
  });

  it('refuses a bad color or a logo from another folder', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await expect(save(w.lead, w.company, null, 'blue')).rejects.toThrow(/hex codes/);
    await expect(save(w.lead, w.company, `00000000-0000-0000-0000-000000000000/logo-${HASH}.png`)).rejects.toThrow(
      /isn't one of this company's/,
    );
  });

  it('switching white-label off locks branding but keeps it', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await save(w.lead, w.company);
    await as(w.staff, 'select public.admin_set_white_label($1, false)', [w.company]);
    await expect(save(w.lead, w.company)).rejects.toThrow();
    const [row] = await as<{ brand_color: string }>(
      w.lead,
      'select brand_color from company_branding where company_id = $1',
      [w.company],
    );
    expect(row.brand_color).toBe('#0f766e');
  });
});

describe('logo files', () => {
  it('the account lead can add logos to their own folder only, once white-label is on', async () => {
    const own = `${w.company}/logo-${HASH}.png`;
    await expect(addFile(w.lead, own)).rejects.toThrow();
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await addFile(w.lead, own);
    await expect(addFile(w.lead, `${w.company}/other-${HASH}.png`)).rejects.toThrow();
    await expect(addFile(w.lead, `${w.company}/logo-${HASH}.svg`)).rejects.toThrow();
    await expect(addFile(w.regional, `${w.company}/icon-${HASH}.png`)).rejects.toThrow();
    await expect(addFile(w.lead, `00000000-0000-0000-0000-000000000000/logo-${HASH}.png`)).rejects.toThrow();
  });
});

describe('the Branding page address', () => {
  it('can’t be taken as a site link name', async () => {
    const [{ add_contract_site: site }] = await as<{ add_contract_site: string }>(
      w.staff,
      `select public.add_contract_site($1, 'Branding', '1 Main St')`,
      [w.company],
    );
    const [{ slug }] = await as<{ slug: string }>(w.staff, 'select slug from facilities where id = $1', [site]);
    expect(slug).toBe('branding-site');
  });
});

describe('branding on public map links (migration 20261229000000)', () => {
  const doc = JSON.stringify({ version: 1, floors: [] });
  const brandFor = (slug: string, map: string) =>
    as<{ company_name: string; display_name: string | null; brand_color: string | null }>(
      null,
      'select company_name, display_name, brand_color from public.get_public_branding($1, $2)',
      [slug, map],
    );
  async function publicMap() {
    const [{ id: site, slug }] = await as<{ id: string; slug: string }>(
      w.lead,
      'select id, slug from facilities where company_id = $1',
      [w.company],
    );
    const [{ id: map }] = await as<{ id: string }>(
      w.lead,
      `insert into maps (facility_id, name, draft) values ($1, 'Garage', $2) returning id`,
      [site, doc],
    );
    await as(w.lead, 'select public.publish_map($1)', [map]);
    await as(w.lead, 'update maps set is_public = true where id = $1', [map]);
    return { slug, map };
  }

  it('a visitor sees the company’s branding on its public map', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await save(w.lead, w.company);
    const { slug, map } = await publicMap();
    expect(await brandFor(slug, map)).toEqual([
      { company_name: `Company ${seq}`, display_name: 'Company', brand_color: '#0f766e' },
    ]);
  });

  it('answers nothing without white-label, once it is turned off, or for a private map', async () => {
    const { slug, map } = await publicMap();
    expect(await brandFor(slug, map)).toEqual([]);
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    expect(await brandFor(slug, map)).toHaveLength(1);
    await as(w.staff, 'select public.admin_set_white_label($1, false)', [w.company]);
    expect(await brandFor(slug, map)).toEqual([]);
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await as(w.lead, 'update maps set is_public = false where id = $1', [map]);
    expect(await brandFor(slug, map)).toEqual([]);
  });

  it('needs the map id as well as the site link', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    const { slug, map } = await publicMap();
    expect(await as(null, 'select * from public.get_public_branding($1, gen_random_uuid())', [slug])).toEqual([]);
    expect(await brandFor('no-such-site', map)).toEqual([]);
  });
});

describe('branding on emails (migration 20261229010000)', () => {
  const brands = (users: string[]) =>
    db.query<{ user_id: string; display_name: string | null }>(
      'select user_id, display_name from public.email_brands($1::uuid[])',
      [users],
    );

  it('only the service role may ask', async () => {
    await expect(as(w.lead, 'select * from public.email_brands($1::uuid[])', [[w.lead]])).rejects.toThrow();
    await expect(as(null, 'select * from public.email_brands($1::uuid[])', [[w.lead]])).rejects.toThrow();
  });

  it('brands the people of a white-label company, and nobody once it is off', async () => {
    expect((await brands([w.lead, w.employee])).rows).toEqual([]);
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await save(w.lead, w.company);
    const rows = (await brands([w.lead, w.regional, w.employee, w.outsider])).rows;
    expect(rows.map((r) => r.user_id).sort()).toEqual([w.lead, w.regional, w.employee].sort());
    expect(rows[0].display_name).toBe('Company');
    await as(w.staff, 'select public.admin_set_white_label($1, false)', [w.company]);
    expect((await brands([w.lead])).rows).toEqual([]);
  });

  it('someone who also belongs to another company, or an admin, gets ours', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    // The outsider also belongs to another company (one without white-label).
    const [{ id: other }] = (
      await db.query<{ id: string }>(`insert into companies (name) values ('Other ${seq}') returning id`)
    ).rows;
    await db.query(`insert into memberships (company_id, user_id, role) values ($1, $2, 'owner')`, [other, w.outsider]);
    await as(w.lead, `select public.add_member($1, $2, 'employee')`, [w.company, `outsider${seq}@other.test`]);
    await as(w.lead, `select public.add_member($1, $2, 'employee')`, [w.company, `staff${seq}@bergeronmaps.test`]);
    expect((await brands([w.outsider, w.staff])).rows).toEqual([]);
  });
});

describe('map addresses (migration 20261229020000)', () => {
  const setDomain = (who: string, domain: string, company = w.company) =>
    as(who, 'select public.admin_set_company_domain($1, $2)', [company, domain]);
  const brandAt = (host: string) =>
    as<{ display_name: string | null }>(null, 'select display_name from public.get_domain_brand($1)', [host]);

  it('only an admin sets one, and only once white-label is on', async () => {
    await expect(setDomain(w.staff, 'maps.company.test')).rejects.toThrow(/white-label on/);
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await expect(setDomain(w.lead, 'maps.company.test')).rejects.toThrow(/Only Bergeron Maps/);
    await setDomain(w.staff, ' Maps.Company.test. ');
    const [row] = await as<{ domain: string; domain_live: boolean }>(
      w.employee,
      'select domain, domain_live from company_branding where company_id = $1',
      [w.company],
    );
    expect(row).toEqual({ domain: 'maps.company.test', domain_live: false });
  });

  it('refuses something that isn’t an address, our own domain, or another company’s address', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await expect(setDomain(w.staff, 'not an address')).rejects.toThrow(/web address/);
    await expect(setDomain(w.staff, 'maps.bergeronmaps.com')).rejects.toThrow(/web address/);
    await setDomain(w.staff, `maps${seq}.company.test`);
    const [{ id: other }] = (
      await db.query<{ id: string }>(`insert into companies (name) values ('Other') returning id`)
    ).rows;
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [other]);
    await expect(setDomain(w.staff, `maps${seq}.company.test`, other)).rejects.toThrow(/Another company/);
  });

  it('a new address starts over as not live', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await setDomain(w.staff, `a${seq}.company.test`);
    await db.query('update company_branding set domain_live = true where company_id = $1', [w.company]);
    await setDomain(w.staff, `a${seq}.company.test`);
    expect(
      (await db.query('select domain_live from company_branding where company_id = $1', [w.company])).rows[0],
    ).toEqual({ domain_live: true });
    await setDomain(w.staff, `b${seq}.company.test`);
    expect(
      (await db.query('select domain_live from company_branding where company_id = $1', [w.company])).rows[0],
    ).toEqual({ domain_live: false });
  });

  it('visitors on the address see the brand, and nothing once white-label is off', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await save(w.lead, w.company);
    await setDomain(w.staff, `c${seq}.company.test`);
    expect(await brandAt(`C${seq}.company.test`)).toEqual([{ display_name: 'Company' }]);
    await as(w.staff, 'select public.admin_set_white_label($1, false)', [w.company]);
    expect(await brandAt(`c${seq}.company.test`)).toEqual([]);
  });

  it('nobody but our team can change the address or mark it live', async () => {
    await as(w.staff, 'select public.admin_set_white_label($1, true)', [w.company]);
    await expect(
      as(w.lead, 'update company_branding set domain_live = true where company_id = $1', [w.company]),
    ).rejects.toThrow();
  });
});

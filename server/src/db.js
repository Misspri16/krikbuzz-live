import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const url = process.env.DATABASE_URL || '';
export const pool = new pg.Pool({
  connectionString: url,
  ssl: url.includes('localhost') ? false : { rejectUnauthorized: false },
  max: 10,
});
export const q = (text, params) => pool.query(text, params);

export async function initDb() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  await q(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'));
}

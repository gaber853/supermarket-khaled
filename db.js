// Tiny data layer: PostgreSQL (DATABASE_URL set) or local SQLite file (fallback).
const usePg = !!process.env.DATABASE_URL;
let impl;
if (usePg) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false },
    max: 5
  });
  let n;
  impl = {
    mode: 'postgres',
    async query(sql, params = []) {
      n = 0;
      const text = sql.replace(/\?/g, () => '$' + (++n));
      const r = await pool.query(text, params);
      return r.rows;
    }
  };
} else {
  let Database;
  try { Database = require('better-sqlite3'); } catch (e) {
    console.error('DATABASE_URL is not set and better-sqlite3 is not installed.'); process.exit(1);
  }
  const db = new Database(process.env.SQLITE_FILE || 'data.sqlite');
  db.pragma('journal_mode = WAL');
  impl = {
    mode: 'sqlite',
    async query(sql, params = []) {
      const st = db.prepare(sql);
      return st.reader ? st.all(...params) : (st.run(...params), []);
    }
  };
}
const AUTO = usePg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
const NUM = usePg ? 'DOUBLE PRECISION' : 'REAL';
async function init() {
  const q = impl.query;
  await q(`CREATE TABLE IF NOT EXISTS categories (id ${AUTO}, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0)`);
  await q(`CREATE TABLE IF NOT EXISTS products (id ${AUTO}, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', category_id INTEGER, price ${NUM} NOT NULL, sale_type TEXT NOT NULL DEFAULT 'unit', image_data TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`);
  await q(`CREATE TABLE IF NOT EXISTS orders (id ${AUTO}, order_code TEXT NOT NULL UNIQUE, customer_name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', total ${NUM} NOT NULL, status TEXT NOT NULL DEFAULT 'new', items TEXT NOT NULL, created_at TEXT NOT NULL)`);
  await q(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const c = await q('SELECT COUNT(*) AS c FROM categories');
  if (Number(c[0].c) === 0) {
    const names = ['ألبان وأجبان', 'خضروات وفواكه', 'عصائر ومشروبات', 'مخبوزات', 'منظفات', 'مواد غذائية'];
    for (let i = 0; i < names.length; i++) await q('INSERT INTO categories (name, sort) VALUES (?, ?)', [names[i], i]);
  }
}
impl.init = init;
module.exports = impl;

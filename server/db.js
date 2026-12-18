// 資料庫：組織、帳號、資料商品、申請／契約、傳輸、中介層紀錄
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'testbed.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS orgs (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, intro TEXT, sector TEXT,
  can_provide INTEGER DEFAULT 1, can_consume INTEGER DEFAULT 1,
  did TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  pw TEXT NOT NULL, org_id INTEGER REFERENCES orgs(id), is_admin INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1, last_login TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  role TEXT, expires_at INTEGER
);
CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY, org_id INTEGER REFERENCES orgs(id), title TEXT NOT NULL,
  summary TEXT, category TEXT, source TEXT, freq TEXT, fmt TEXT DEFAULT 'JSON',
  policy_action TEXT DEFAULT '僅限下載', policy_days INTEGER DEFAULT 30,
  policy_purpose TEXT, no_redistribute INTEGER DEFAULT 1,
  auto_approve INTEGER DEFAULT 0, status TEXT DEFAULT 'published',
  created_at TEXT DEFAULT (datetime('now')), published_at TEXT
);
CREATE TABLE IF NOT EXISTS contracts (
  id INTEGER PRIMARY KEY, no TEXT, asset_id INTEGER REFERENCES assets(id),
  consumer_org INTEGER REFERENCES orgs(id), provider_org INTEGER REFERENCES orgs(id),
  purpose TEXT, status TEXT DEFAULT 'pending', reason TEXT,
  created_at TEXT DEFAULT (datetime('now')), decided_at TEXT, expires_at TEXT, ended_at TEXT
);
CREATE TABLE IF NOT EXISTS transfers (
  id INTEGER PRIMARY KEY, no TEXT, contract_id INTEGER REFERENCES contracts(id),
  status TEXT DEFAULT 'running', step INTEGER DEFAULT 0, message TEXT,
  records INTEGER, bytes INTEGER, file TEXT, sha_p TEXT, sha_c TEXT, audit TEXT,
  live INTEGER DEFAULT 0, started_at TEXT DEFAULT (datetime('now')), finished_at TEXT
);
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY, ts TEXT DEFAULT (datetime('now')), kind TEXT,
  org_id INTEGER, text TEXT, ref TEXT
);
`);
// 後加欄位（舊資料庫自動補上）
for (const [t, c] of [['users', 'alt_org INTEGER'], ['sessions', 'org_id INTEGER'], ['contracts', 'ext_id INTEGER'], ['assets', 'ext_ref TEXT'],
  ['transfers', 'job_id TEXT'], ['transfers', 'exchange_id TEXT'], ['transfers', 'via TEXT'], ['assets', 'creds TEXT'], ['assets', 'terms TEXT'], ['assets', 'period TEXT'], ['assets', 'schema TEXT'], ['assets', 'file_name TEXT'], ['assets', 'file_bytes INTEGER'], ['assets', 'rows_n INTEGER'], ['orgs', 'name_en TEXT'], ['users', 'alts TEXT'], ['assets', 'open INTEGER DEFAULT 0'], ['assets', 'api_url TEXT'], ['users', 'org_admin INTEGER DEFAULT 0'], ['users', "perms TEXT DEFAULT 'both'"], ['users', 'created_at TEXT'], ['users', 'must_change INTEGER DEFAULT 0'], ['assets', 'doc TEXT'], ['assets', 'api_cfg TEXT'],
  // 12/16 會前會：契約保存簽署當時的條件版本；申請可附協商意見
  ['assets', 'version INTEGER DEFAULT 1'], ['contracts', 'terms TEXT'], ['contracts', 'version INTEGER'], ['contracts', 'note TEXT'],
  // 中介層：改簽（新契約取代舊契約）與資料提供者要求的改簽期限
  ['contracts', 'renew_of INTEGER'], ['contracts', 'renew_due TEXT'], ['orgs', 'uni_no TEXT'], ['contracts', 'reason_code TEXT'], ['orgs', 'open_src INTEGER DEFAULT 0']]) {
  try { db.exec(`ALTER TABLE ${t} ADD COLUMN ${c}`); } catch { /* 已存在 */ }
}

db.exec(`
CREATE TABLE IF NOT EXISTS streams (
  id INTEGER PRIMARY KEY, contract_id INTEGER REFERENCES contracts(id), status TEXT DEFAULT 'started',
  started_at TEXT DEFAULT (datetime('now')), ended_at TEXT, interval_s INTEGER, next_at INTEGER DEFAULT 0,
  token_exp INTEGER, token_n INTEGER DEFAULT 1, calls INTEGER DEFAULT 0, records INTEGER DEFAULT 0, bytes INTEGER DEFAULT 0,
  fails INTEGER DEFAULT 0, last_at TEXT, last_n INTEGER, message TEXT, by_org INTEGER,
  win_start INTEGER, w_calls INTEGER DEFAULT 0, w_records INTEGER DEFAULT 0, w_bytes INTEGER DEFAULT 0, w_hp TEXT, w_hc TEXT, w_bad INTEGER DEFAULT 0, live INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS stream_windows (
  id INTEGER PRIMARY KEY, stream_id INTEGER REFERENCES streams(id), win_start TEXT, win_end TEXT,
  calls INTEGER, records INTEGER, bytes INTEGER, digest_p TEXT, digest_c TEXT, audit TEXT
);
`);

// 中介層：規則手冊版本、會員憑證、入會申請、互認的資料空間
db.exec(`
CREATE TABLE IF NOT EXISTS rulebooks (
  ver TEXT PRIMARY KEY, title TEXT, summary TEXT, published_at TEXT DEFAULT (datetime('now')), current INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS credentials (
  id INTEGER PRIMARY KEY, org_id INTEGER REFERENCES orgs(id), type TEXT DEFAULT 'MembershipCredential', space TEXT, rulebook TEXT,
  issued_at TEXT DEFAULT (datetime('now')), expires_at TEXT, status TEXT DEFAULT 'valid', reason TEXT, changed_at TEXT
);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, name_en TEXT, uni_no TEXT, sector TEXT, contact TEXT, email TEXT,
  provide INTEGER DEFAULT 1, consume INTEGER DEFAULT 1, intro TEXT, rulebook TEXT, status TEXT DEFAULT 'pending', reason TEXT,
  org_id INTEGER, created_at TEXT DEFAULT (datetime('now')), decided_at TEXT
);
CREATE TABLE IF NOT EXISTS trusted_spaces (
  id INTEGER PRIMARY KEY, name TEXT, authority TEXT, did TEXT, status TEXT, note TEXT
);
`);

function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
}
function checkPw(pw, stored) {
  const [salt, h] = String(stored).split(':');
  if (!salt || !h) return false;
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(pw, salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// 設了 SEED_SECRET 時，密碼由「密鑰＋帳號」推導，主機重開（例如 Render 免費方案）也不會變
function genPw(username) {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const sec = process.env.SEED_SECRET;
  const bytes = sec && username ? crypto.createHmac('sha256', sec).update(String(username)).digest().subarray(0, 10) : crypto.randomBytes(10);
  let s = '';
  for (const x of bytes) s += abc[x % abc.length];
  return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8);
}
function log(kind, org_id, text, ref) {
  db.prepare('INSERT INTO ledger (kind, org_id, text, ref) VALUES (?,?,?,?)').run(kind, org_id ?? null, text, ref ?? null);
}
const didOf = (slug) => `did:web:dataspace.tw:participants:${slug}`;

module.exports = { db, hashPw, checkPw, genPw, log, didOf, DATA_DIR };

// 帳號永久保存：免費主機重啟會清空本機 SQLite，因此把「帳號狀態」另存到外部 Postgres（DATABASE_URL，例如 Neon 免費方案）。
// 只存帳號（密碼雜湊、姓名、所屬組織、權限、管理員、停用、是否需改密碼），交換資料仍留在本機。
// 未設定 DATABASE_URL 時一切照舊（不保存）。
const { db } = require('./db');
const URL = process.env.DATABASE_URL || '';
let pool = null;
const enabled = () => !!URL;

async function init() {
  if (!URL) return;
  const { Pool } = require('pg');
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(URL);
  pool = new Pool({ connectionString: URL, ssl: local ? false : { rejectUnauthorized: false }, max: 3, idleTimeoutMillis: 30000 });
  await pool.query(`CREATE TABLE IF NOT EXISTS accounts (
    username TEXT PRIMARY KEY, name TEXT NOT NULL, pw TEXT NOT NULL, org_name TEXT, alts TEXT,
    org_admin INTEGER DEFAULT 0, perms TEXT, active INTEGER DEFAULT 1, must_change INTEGER DEFAULT 0, is_admin INTEGER DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT now())`);
  await pool.query('ALTER TABLE accounts ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ');
  await pool.query('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at TIMESTAMPTZ DEFAULT now())');
}
// 小型鍵值保存（例如開放資料快取、TDX 用量），主機重啟後仍在
async function kvGet(k) {
  if (!pool) return null;
  try { const { rows } = await pool.query('SELECT v FROM kv WHERE k = $1', [k]); return rows[0] ? JSON.parse(rows[0].v) : null; } catch (e) { console.error('[store] 讀取失敗：', e.message); return null; }
}
async function kvSet(k, v) {
  if (!pool) return;
  try { await pool.query('INSERT INTO kv (k, v, updated_at) VALUES ($1,$2, now()) ON CONFLICT (k) DO UPDATE SET v = $2, updated_at = now()', [k, JSON.stringify(v)]); } catch (e) { console.error('[store] 寫入失敗：', e.message); }
}

// 啟動時把保存的帳號狀態套回本機（覆蓋設定檔的臨時密碼；頁面上新增的成員也一併還原）
async function load() {
  if (!pool) return 0;
  const { rows } = await pool.query('SELECT * FROM accounts');
  const orgId = (name) => name ? (db.prepare('SELECT id FROM orgs WHERE name = ?').get(name) || {}).id ?? null : null;
  for (const r of rows) {
    const alts = JSON.parse(r.alts || '[]').map(orgId).filter(Boolean);
    const cur = db.prepare('SELECT id FROM users WHERE username = ?').get(r.username);
    if (cur) {
      db.prepare('UPDATE users SET name = ?, pw = ?, org_admin = ?, perms = ?, active = ?, must_change = ?, last_login = COALESCE(?, last_login) WHERE id = ?')
        .run(r.name, r.pw, r.org_admin, r.perms, r.active, r.must_change, r.last_login ? new Date(r.last_login).toISOString().replace('T', ' ').slice(0, 19) : null, cur.id);
    } else {
      const oid = orgId(r.org_name);
      if (!oid && !r.is_admin) continue; // 組織已不存在
      db.prepare("INSERT INTO users (username, name, pw, org_id, alt_org, alts, org_admin, perms, active, must_change, is_admin, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?, datetime('now'))")
        .run(r.username, r.name, r.pw, oid, alts[0] || null, JSON.stringify(alts), r.org_admin, r.perms, r.active, r.must_change, r.is_admin);
    }
  }
  return rows.length;
}

// 帳號有變動就寫回（不阻擋畫面；失敗只記錄）
function save(userId) {
  if (!pool) return;
  const u = db.prepare('SELECT u.*, o.name org_name FROM users u LEFT JOIN orgs o ON o.id = u.org_id WHERE u.id = ?').get(userId);
  if (!u) return;
  const alts = JSON.parse(u.alts || '[]').map((i) => (db.prepare('SELECT name FROM orgs WHERE id = ?').get(i) || {}).name).filter(Boolean);
  pool.query(`INSERT INTO accounts (username, name, pw, org_name, alts, org_admin, perms, active, must_change, is_admin, updated_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now())
    ON CONFLICT (username) DO UPDATE SET name = $2, pw = $3, org_name = $4, alts = $5, org_admin = $6, perms = $7, active = $8, must_change = $9, is_admin = $10, updated_at = now()`,
  [u.username, u.name, u.pw, u.org_name, JSON.stringify(alts), u.org_admin || 0, u.perms, u.active, u.must_change || 0, u.is_admin || 0])
    .catch((e) => console.error('[store] 帳號保存失敗：', e.message));
}

// 登入時間另存，主機重啟後「最後登入」仍在（帳號若尚未存過，先整筆存起來）
async function touchLogin(userId) {
  if (!pool) return;
  const u = db.prepare('SELECT username FROM users WHERE id = ?').get(userId);
  if (!u) return;
  try {
    const r = await pool.query('UPDATE accounts SET last_login = now() WHERE username = $1', [u.username]);
    if (!r.rowCount) { save(userId); setTimeout(() => pool.query('UPDATE accounts SET last_login = now() WHERE username = $1', [u.username]).catch(() => {}), 1500); }
  } catch (e) { console.error('[store] 登入時間保存失敗：', e.message); }
}
module.exports = { enabled, init, load, save, kvGet, kvSet, touchLogin };

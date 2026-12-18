// 資料空間連接器 測試環境（第一步：可試用版）
// 介面與流程依 116 年連接器目標設計；交換流程由程式模擬 EDC 的協商／EDR／傳輸／稽核步驟，資料為真實讀取。
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { db, hashPw, checkPw, genPw, log, didOf, DATA_DIR } = require('./db');
const ix = require('./ix');
let IX = null; // 中介層模組（會員憑證查驗）
const { seed } = require('./seed');
const sources = require('./sources');
const agreement = require('./agreement');
const tcc = require('./tcc');
const store = require('./store');
const docmeta = require('./docmeta');
const secrets = require('./secrets');

seed();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
  next();
});

const q = (sql, ...a) => db.prepare(sql).all(...a);
const one = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
// 契約編號：中介層（TCC）登錄的契約沿用其編號；本機示範契約用 93xxxx
const ctNo = (id) => { const r = one('SELECT ext_id FROM contracts WHERE id = ?', Number(id)); return 'CT-' + (r && r.ext_id ? r.ext_id : 930000 + Number(id)); };
// 兩個網站：依網址決定是資料提供者（景翊）還是資料使用者（運點）的連接器
const PROVIDER_HOST = String(process.env.PROVIDER_HOST || '').toLowerCase();
const CONSUMER_HOST = String(process.env.CONSUMER_HOST || '').toLowerCase();
// 路徑模式（單一網址部署，例如 Render）：/provider/... 與 /consumer/...
app.use((req, res, next) => {
  const m = /^\/(provider|consumer|connector|intermediary)(\/|$)/.exec(req.url);
  if (!m) return next();
  if (!m[2]) return res.redirect(302, '/' + m[1] + '/');
  req.pathSite = m[1]; req.url = req.url.slice(m[1].length + 1) || '/';
  next();
});
if (process.env.PATH_SITES === '1') {
  app.get('/', (req, res, next) => (req.pathSite ? next() : res.redirect(302, '/connector/')));
}
const cleanTerms = (t) => (Array.isArray(t) ? t : []).filter((x) => Array.isArray(x) && x[0] && x[1]).slice(0, 24).map((x) => x[2] ? [String(x[0]).slice(0, 20), String(x[1]).slice(0, 200), String(x[2]).slice(0, 30)] : [String(x[0]).slice(0, 20), String(x[1]).slice(0, 200)]);
const { STD_TERMS } = require('./terms');
// 通用 API 來源：讀出資料集的 API 設定與（解密後的）金鑰，只在伺服器端使用
async function apiOf(assetId) {
  const r = one('SELECT api_cfg FROM assets WHERE id = ?', Number(assetId));
  if (!r || !r.api_cfg) return null;
  const cfg = JSON.parse(r.api_cfg);
  return { cfg, sec: cfg.auth !== 'none' && cfg.ref ? await secrets.get(cfg.ref, 'api') : null };
}
const secOf = (auth, b) => (auth === 'oauth2' ? { client_id: String(b.client_id || '').slice(0, 200), client_secret: String(b.client_secret || '').slice(0, 500) } : auth === 'none' ? null : { key: String(b.key || '').slice(0, 1000) });
const sidName = (req) => (req.pathSite ? 'sid_' + req.pathSite : 'sid');
const siteOf = (req) => { if (req.pathSite) return req.pathSite; const h = String(req.hostname || '').toLowerCase(); return h && h === PROVIDER_HOST ? 'provider' : h && h === CONSUMER_HOST ? 'consumer' : (process.env.SITE || 'all'); };
const txNo = (id) => 'TX-' + (100000 + Number(id));
const connDir = (orgId, sub) => { const d = path.join(DATA_DIR, 'connectors', 'org' + orgId, sub); fs.mkdirSync(d, { recursive: true }); return d; };

// ---------- 登入與身分 ----------
const SESSION_HOURS = 12;
const tries = new Map();
function parseCookie(h) { const o = {}; (h || '').split(';').forEach((p) => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }); return o; }
function auth(req, res, next) {
  const sid = parseCookie(req.headers.cookie)[sidName(req)];
  const s = sid && one('SELECT s.token, s.user_id, s.role, s.expires_at, COALESCE(s.org_id, u.org_id) org_id, u.username, u.name, u.is_admin, u.active, u.org_admin, u.org_id home_org, u.perms, u.must_change FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?', sid);
  if (!s || s.expires_at < Date.now() || !s.active) return res.status(401).json({ error: '請先登入' });
  const site = siteOf(req);
  if (site !== 'all' && s.role !== (site === 'connector' ? 'participant' : site) && s.role !== 'operator') return res.status(401).json({ error: '請先登入' });
  if (site === 'intermediary' && s.role !== 'operator') return res.status(401).json({ error: '請先登入' });
  // 會員憑證被中介層暫停或撤銷：連接器立即失去存取權
  if (s.role !== 'operator' && s.org_id && IX && !IX.credValid(s.org_id)) return res.status(401).json({ error: '本組織的會員資格已被暫停，請洽資料空間管理機構' });
  req.s = s;
  req.org = s.org_id ? one('SELECT * FROM orgs WHERE id = ?', s.org_id) : null;
  if (s.must_change && !/\/api\/(me|password|logout|site|agreement-ready)$/.test(req.path)) return res.status(403).json({ error: '請先設定自己的密碼', mustChange: true });
  next();
}
const permOk = (req, role) => req.s.perms === 'both' || !req.s.perms || (role === 'provider' ? req.s.perms === 'provide' : req.s.perms === 'consume');
const asRole = (role) => (req, res, next) => {
  if (!(req.s.role === role || (req.s.role === 'participant' && role !== 'operator'))) return res.status(403).json({ error: '目前身分無法執行此操作' });
  if (role !== 'operator' && !permOk(req, role)) return res.status(403).json({ error: role === 'provider' ? '你的帳號沒有「提供資料」權限，請洽組織管理員' : '你的帳號沒有「取得資料」權限，請洽組織管理員' });
  next();
};
const isPart = (req) => req.s.role === 'participant';

app.post('/api/login', (req, res) => {
  const ip = req.ip, t = tries.get(ip) || { n: 0, at: Date.now() };
  if (Date.now() - t.at > 600000) { t.n = 0; t.at = Date.now(); }
  if (t.n >= 10) return res.status(429).json({ error: '嘗試次數過多，請 10 分鐘後再試' });
  const { username, password } = req.body || {};
  const u = one('SELECT * FROM users WHERE username = ?', String(username || '').trim().toLowerCase());
  if (!u || !u.active || !checkPw(String(password || ''), u.pw)) { t.n++; tries.set(ip, t); return res.status(401).json({ error: '帳號或密碼不正確' }); }
  tries.delete(ip);
  const site = siteOf(req);
  let org = u.org_id ? one('SELECT * FROM orgs WHERE id = ?', u.org_id) : null;
  let role;
  if (site === 'intermediary' && !u.is_admin) { t.n++; tries.set(ip, t); return res.status(403).json({ error: '中介層營運台只供營運者登入；參與者請到雲端連接器登入' }); }
  if (!u.is_admin && org && IX && !IX.credValid(org.id)) return res.status(403).json({ error: `「${org.name}」的會員憑證已被暫停或撤銷，暫時無法登入連接器。請洽資料空間管理機構` });
  if (u.is_admin) role = 'operator';
  else if (site === 'connector') role = 'participant';
  else if (site === 'all') role = org.can_consume ? 'consumer' : 'provider';
  else {
    const can = (o) => o && (site === 'provider' ? o.can_provide : o.can_consume);
    if (!can(org) && u.alt_org) org = one('SELECT * FROM orgs WHERE id = ?', u.alt_org);
    if (!can(org)) { t.n++; tries.set(ip, t); return res.status(403).json({ error: site === 'provider' ? '這個帳號屬於資料使用者，請改到資料使用者連接器登入' : '這個帳號屬於資料提供者，請改到資料提供者連接器登入' }); }
    role = site;
  }
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions (token, user_id, role, expires_at, org_id) VALUES (?,?,?,?,?)', token, u.id, role, Date.now() + SESSION_HOURS * 3600000, org ? org.id : null);
  run("UPDATE users SET last_login = datetime('now') WHERE id = ?", u.id);
  store.touchLogin(u.id);
  res.set('Set-Cookie', `${sidName(req)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}${req.secure ? '; Secure' : ''}`);
  res.json({ ok: true });
});
const orgIdsOf = (u) => { let alts = []; try { alts = JSON.parse(u.alts || '[]'); } catch { /* 舊資料 */ } if (!alts.length && u.alt_org) alts = [u.alt_org]; return [...new Set([u.org_id, ...alts].filter(Boolean))]; };
app.post('/api/switch-org', auth, (req, res) => {
  const ids = orgIdsOf(one('SELECT * FROM users WHERE id = ?', req.s.user_id));
  const to = Number(req.body.org_id);
  if (!isPart(req) || !ids.includes(to)) return res.status(400).json({ error: '這個帳號不能切換到該組織' });
  run('UPDATE sessions SET org_id = ? WHERE token = ?', to, req.s.token);
  res.json({ ok: true });
});
app.post('/api/logout', auth, (req, res) => { run('DELETE FROM sessions WHERE token = ?', req.s.token); res.set('Set-Cookie', `${sidName(req)}=; Path=/; Max-Age=0`); res.json({ ok: true }); });
app.get('/api/agreement-ready', auth, (req, res) => res.json({ ok: agreement.available() }));
app.get('/api/me', auth, (req, res) => {
  res.json({ name: req.s.name, username: req.s.username, role: req.s.role, admin: !!req.s.is_admin, orgAdmin: !!req.s.org_admin && req.s.org_id === req.s.home_org, mustChange: !!req.s.must_change, perms: req.s.perms || 'both',
    orgs: orgIdsOf(one('SELECT * FROM users WHERE id = ?', req.s.user_id)).map((i) => one('SELECT id, name, name_en FROM orgs WHERE id = ?', i)),
    creds: req.org && IX ? [IX.credOf(req.org.id)].filter(Boolean) : [],
    org: req.org && { id: req.org.id, name: req.org.name, name_en: req.org.name_en || '', did: req.org.did, created_at: req.org.created_at, sector: req.org.sector, canProvide: !!req.org.can_provide, canConsume: !!req.org.can_consume } });
});
app.post('/api/role', auth, (req, res) => {
  const r = req.body.role;
  if (siteOf(req) !== 'all') return res.status(400).json({ error: '這個網站只提供單一身分' });
  if (!req.org || !((r === 'provider' && req.org.can_provide) || (r === 'consumer' && req.org.can_consume))) return res.status(400).json({ error: '此組織沒有這個身分' });
  run('UPDATE sessions SET role = ? WHERE token = ?', r, req.s.token);
  res.json({ ok: true });
});
// ---------- 成員管理：組織管理員自行管理本組織的個人帳號（對照 Catena-X 公司管理員、日本 gBizID Prime/Member） ----------
const orgAdmin = (req, res, next) => (req.s.org_admin && req.s.org_id === req.s.home_org ? next() : res.status(403).json({ error: '只有組織管理員可以管理成員' }));
const PERM_TXT = { both: '提供＋取得', provide: '只能提供', consume: '只能取得' };
const memberOf = (req, id) => one('SELECT * FROM users WHERE id = ? AND org_id = ?', Number(id), req.s.home_org);
// ---------- 外部平臺金鑰（例如 TDX）：組織管理員自行設定，只能寫入、不能讀出 ----------
const orgNameOf = (id) => one('SELECT name FROM orgs WHERE id = ?', id).name;
app.get('/api/org-keys/tdx', auth, async (req, res) => res.json({ ...(await secrets.status(orgNameOf(req.s.org_id), 'tdx')), canEdit: !!req.s.org_admin && req.s.org_id === req.s.home_org, platform: !!sources.platformCred(), usage: await sources.tdxUsage('org-' + req.s.org_id) }));
app.put('/api/org-keys/tdx', auth, orgAdmin, async (req, res) => {
  const id = String(req.body.client_id || '').trim(), sec = String(req.body.client_secret || '').trim();
  if (!id || !sec || id.length > 200 || sec.length > 200) return res.status(400).json({ error: '請輸入 Client ID 與 Client Secret' });
  try { await sources.tdxAuth({ client_id: id, client_secret: sec }); } catch (e) { return res.status(400).json({ error: e.message }); }
  await secrets.set(orgNameOf(req.s.home_org), 'tdx', { client_id: id, client_secret: sec }, req.s.name);
  log('member', req.s.home_org, `${req.s.name} 設定本單位的 TDX 金鑰（已加密保存，畫面與中介層都看不到）`);
  res.json(await secrets.status(orgNameOf(req.s.home_org), 'tdx'));
});
app.delete('/api/org-keys/tdx', auth, orgAdmin, async (req, res) => {
  await secrets.del(orgNameOf(req.s.home_org), 'tdx');
  log('member', req.s.home_org, `${req.s.name} 刪除本單位的 TDX 金鑰`);
  res.json({ ok: true });
});

app.get('/api/members', auth, orgAdmin, (req, res) => {
  res.json(q("SELECT id, username, name, org_admin, active, COALESCE(perms, 'both') perms, last_login, created_at FROM users WHERE org_id = ? ORDER BY org_admin DESC, active DESC, id", req.s.home_org)
    .map((u) => ({ ...u, self: u.id === req.s.user_id })));
});
app.post('/api/members', auth, orgAdmin, (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim().slice(0, 40);
  const perms = PERM_TXT[req.body.perms] ? req.body.perms : 'both';
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) return res.status(400).json({ error: '帳號請用 3–30 個英文小寫、數字或 . _ -' });
  if (!name) return res.status(400).json({ error: '請填寫姓名' });
  if (one('SELECT id FROM users WHERE username = ?', username)) return res.status(400).json({ error: '這個帳號已經有人使用' });
  const pw = genPw();
  const nu = run("INSERT INTO users (username, name, pw, org_id, alts, perms, org_admin, must_change, created_at) VALUES (?,?,?,?, '[]', ?, ?, 1, datetime('now'))", username, name, hashPw(pw), req.s.home_org, perms, req.body.org_admin ? 1 : 0);
  store.save(Number(nu.lastInsertRowid));
  log('member', req.s.home_org, `${req.s.name} 新增成員 ${name}（${username}，${PERM_TXT[perms]}${req.body.org_admin ? '，組織管理員' : ''}）`);
  res.json({ username, password: pw });
});
app.post('/api/members/:id/:act', auth, orgAdmin, (req, res) => {
  const u = memberOf(req, req.params.id);
  if (!u) return res.status(404).json({ error: '找不到這位成員' });
  const act = req.params.act, self = u.id === req.s.user_id;
  if (self && ['disable', 'unadmin'].includes(act)) return res.status(400).json({ error: '不能停用自己或拿掉自己的管理員身分' });
  if (act === 'disable') { run('UPDATE users SET active = 0 WHERE id = ?', u.id); run('DELETE FROM sessions WHERE user_id = ?', u.id); store.save(u.id); log('member', req.s.home_org, `${req.s.name} 停用成員 ${u.name}（${u.username}）`); return res.json({ ok: true }); }
  if (act === 'enable') { run('UPDATE users SET active = 1 WHERE id = ?', u.id); store.save(u.id); log('member', req.s.home_org, `${req.s.name} 恢復成員 ${u.name}（${u.username}）`); return res.json({ ok: true }); }
  if (act === 'admin' || act === 'unadmin') { run('UPDATE users SET org_admin = ? WHERE id = ?', act === 'admin' ? 1 : 0, u.id); store.save(u.id); log('member', req.s.home_org, `${req.s.name} ${act === 'admin' ? '指定' : '取消'} ${u.name} 為組織管理員`); return res.json({ ok: true }); }
  if (act === 'perms') { const p = PERM_TXT[req.body.perms] ? req.body.perms : null; if (!p) return res.status(400).json({ error: '權限不正確' }); run('UPDATE users SET perms = ? WHERE id = ?', p, u.id); store.save(u.id); log('member', req.s.home_org, `${req.s.name} 將 ${u.name} 的權限改為「${PERM_TXT[p]}」`); return res.json({ ok: true }); }
  if (act === 'reset') { const pw = genPw(); run('UPDATE users SET pw = ?, must_change = 1 WHERE id = ?', hashPw(pw), u.id); store.save(u.id); run('DELETE FROM sessions WHERE user_id = ?', u.id); log('member', req.s.home_org, `${req.s.name} 重設 ${u.name} 的密碼`); return res.json({ password: pw }); }
  res.status(400).json({ error: '不支援的操作' });
});

app.post('/api/password', auth, (req, res) => {
  const { current, next: nw } = req.body || {};
  const u = one('SELECT * FROM users WHERE id = ?', req.s.user_id);
  if (!checkPw(String(current || ''), u.pw)) return res.status(400).json({ error: '目前密碼不正確' });
  if (String(nw || '').length < 8) return res.status(400).json({ error: '新密碼至少 8 個字元' });
  if (checkPw(String(nw), u.pw)) return res.status(400).json({ error: '新密碼不能和目前密碼相同' });
  run('UPDATE users SET pw = ?, must_change = 0 WHERE id = ?', hashPw(nw), u.id);
  store.save(u.id);
  res.json({ ok: true });
});

// ---------- 網站資訊與連線狀態 ----------
app.get('/api/site', (req, res) => res.json({ site: siteOf(req), tcc: tcc.enabled() }));
const healthCache = {};
app.get('/api/status', auth, async (req, res) => {
  if (!tcc.enabled()) return res.json({ ok: true, text: '測試環境（模擬交換）', tcc: false });
  const side = req.s.role === 'provider' ? 'provider' : 'consumer';
  const c = healthCache[side];
  if (!c || Date.now() - c.at > 30000) healthCache[side] = { at: Date.now(), v: await tcc.health(side) };
  res.json({ ...healthCache[side].v, tcc: true, side, syncError: syncErr });
});

// ---------- 與 TCC 中介層同步有效契約 ----------
let lastSync = 0, syncErr = null, syncing = null, lastOk = false;
const tccOrg = (envName, def) => one('SELECT * FROM orgs WHERE name = ?', process.env[envName] || def) || one('SELECT * FROM orgs WHERE name LIKE ? ORDER BY id LIMIT 1', (process.env[envName] || def) + '%');
async function syncTcc(force) {
  if (!tcc.enabled()) return;
  if (syncing) return syncing;
  if (!force && Date.now() - lastSync < 60000) return;
  lastSync = Date.now();
  syncing = (async () => {
    const P = tccOrg('TCC_PROVIDER_ORG', '景翊科技'), C = tccOrg('TCC_CONSUMER_ORG', '運點科技');
    if (!P || !C) return;
    try {
      const r = await tcc.contracts();
      if (syncErr || !lastOk) console.log('[tcc] 已連上中介層，有效契約', r.contracts.length, '份');
      syncErr = null; lastOk = true;
      const ids = [];
      for (const k of r.contracts) {
        const ext = Number(k.id); if (!ext) continue;
        ids.push(ext);
        const ref = 'tcc:' + k.name;
        let a = one('SELECT * FROM assets WHERE ext_ref = ?', ref);
        if (!a) {
          const ar = run(`INSERT INTO assets (org_id, title, summary, category, source, freq, policy_action, policy_days, policy_purpose, auto_approve, published_at, ext_ref)
            VALUES (?,?,?,?,?,?,?,?,?,0, datetime('now'), ?)`, P.id, k.name, '全臺道路事故、施工、管制、阻塞等即時事件（Real-Time Traffic Incident API），含發生時間、路名、行政區、方向與起訖座標。資料由景翊科技連接器直接提供。',
            '交通', 'tcc', '即時（持續更新）', '僅限下載', 30, '導航、行程規劃', ref);
          run('UPDATE assets SET creds = ?, terms = ? WHERE ext_ref = ?', JSON.stringify(['MembershipCredential']),
            JSON.stringify(STD_TERMS('導航與路況提示、交通管理與規劃')), ref);
          a = one('SELECT * FROM assets WHERE id = ?', Number(ar.lastInsertRowid));
          log('publish', P.id, `${P.name} 發布「${k.name}」到資料目錄（只記錄詮釋資料，資料留在資料提供者）`, 'A' + a.id);
        }
        const exp = k.expires ? String(k.expires).replace('T', ' ').slice(0, 19) : null;
        const c = one('SELECT * FROM contracts WHERE ext_id = ?', ext);
        if (!c) {
          const cr = run(`INSERT INTO contracts (asset_id, consumer_org, provider_org, purpose, status, decided_at, expires_at, ext_id) VALUES (?,?,?,?, 'active', datetime('now'), ?, ?)`,
            a.id, C.id, P.id, '導航路況提示', exp, ext);
          log('contract', P.id, `中介層登錄契約 CT-${ext}：${C.name} 使用「${k.name}」（版本 ${k.version || '—'}）`, 'CT-' + ext);
          void cr;
        } else if (c.status !== 'active' || c.expires_at !== exp) {
          run("UPDATE contracts SET status = 'active', expires_at = ?, ended_at = NULL WHERE id = ?", exp, c.id);
        }
      }
      for (const c of q("SELECT * FROM contracts WHERE ext_id IS NOT NULL AND status = 'active'")) {
        if (!ids.includes(c.ext_id)) {
          run("UPDATE contracts SET status = 'terminated', ended_at = datetime('now') WHERE id = ?", c.id);
          log('terminate', c.provider_org, `中介層已撤銷契約 CT-${c.ext_id}，之後的取用將被拒絕`, 'CT-' + c.ext_id);
        }
      }
    } catch (e) { syncErr = e.name === 'AbortError' ? '查詢契約逾時' : e.message; console.error('[tcc] sync', syncErr); }
  })().finally(() => { syncing = null; });
  return syncing;
}
if (tcc.enabled()) { syncTcc(true); setInterval(() => syncTcc(true), 5 * 60000); }

// ---------- 共用：到期處理 ----------
function expireContracts() {
  const rows = q("SELECT id, provider_org, consumer_org FROM contracts WHERE status = 'active' AND expires_at < datetime('now')");
  for (const c of rows) { run("UPDATE contracts SET status = 'expired', ended_at = datetime('now') WHERE id = ?", c.id); log('expire', c.provider_org, `契約 ${ctNo(c.id)} 到期，自動失效`, ctNo(c.id)); }
  // 資料提供者要求改簽且已過期限、仍未改簽的契約：退役（對照 Tractus-X EDC Agreement Retirement）
  const due = q(`SELECT c.id, c.provider_org, c.consumer_org FROM contracts c JOIN assets a ON a.id = c.asset_id
    WHERE c.status = 'active' AND c.renew_due IS NOT NULL AND c.renew_due < datetime('now') AND COALESCE(c.version, 1) < COALESCE(a.version, 1)`);
  for (const c of due) { run("UPDATE contracts SET status = 'retired', ended_at = datetime('now') WHERE id = ?", c.id); log('terminate', c.consumer_org, `契約 ${ctNo(c.id)} 未在資料提供者要求的期限內改簽為新版條件，依規則手冊退役；之後的取用將被拒絕`, ctNo(c.id)); }
}
const contractView = (c) => c && ({ ...c, no: ctNo(c.id) });

// ---------- 首頁 ----------
app.get('/api/home', auth, async (req, res) => {
  await syncTcc();
  expireContracts();
  const o = req.s.org_id;
  if (req.s.role === 'provider') {
    return res.json({
      assets: one("SELECT COUNT(*) c FROM assets WHERE org_id = ? AND status = 'published'", o).c,
      pending: one("SELECT COUNT(*) c FROM contracts WHERE provider_org = ? AND status = 'pending'", o).c,
      active: one("SELECT COUNT(*) c FROM contracts WHERE provider_org = ? AND status = 'active'", o).c,
      sent: one("SELECT COUNT(*) c FROM transfers t JOIN contracts c ON c.id = t.contract_id WHERE c.provider_org = ? AND t.status = 'done'", o).c
    });
  }
  res.json({
    catalog: one("SELECT COUNT(*) c FROM assets WHERE status = 'published' AND org_id != ?", o).c,
    pending: one("SELECT COUNT(*) c FROM contracts WHERE consumer_org = ? AND status = 'pending'", o).c,
    active: one("SELECT COUNT(*) c FROM contracts WHERE consumer_org = ? AND status = 'active'", o).c,
    received: one("SELECT COUNT(*) c FROM transfers t JOIN contracts c ON c.id = t.contract_id WHERE c.consumer_org = ? AND t.status = 'done'", o).c
  });
});

// ---------- 資料使用者：目錄與申請 ----------
app.get('/api/catalog', auth, asRole('consumer'), async (req, res) => {
  await syncTcc();
  expireContracts();
  const kw = '%' + String(req.query.q || '').trim() + '%';
  const rows = q(`SELECT a.*, o.name provider, o.name_en provider_en, o.did provider_did FROM assets a JOIN orgs o ON o.id = a.org_id
    WHERE a.status = 'published' AND (COALESCE(a.open, 0) = 1 OR EXISTS (SELECT 1 FROM credentials cr WHERE cr.org_id = a.org_id AND cr.status = 'valid')) AND (a.title LIKE ? OR a.summary LIKE ? OR o.name LIKE ? OR a.category LIKE ?) ORDER BY (a.org_id = ?) DESC, a.id`, kw, kw, kw, kw, req.s.org_id);
  for (const a of rows) {
    a.own = a.org_id === req.s.org_id;
    a.live = a.source === 'tcc' || sources.isLive(a.source);
    if (!a.own) { delete a.api_cfg; if (a.source === 'http') delete a.api_url; } // API 位址只留在提供者連接器
    const c = one('SELECT id, status FROM contracts WHERE asset_id = ? AND consumer_org = ? ORDER BY id DESC LIMIT 1', a.id, req.s.org_id);
    const ce = c ? one('SELECT expires_at, ext_id FROM contracts WHERE id = ?', c.id) : null;
    a.contract = c ? { id: c.id, no: ctNo(c.id), status: c.status, expires_at: ce.expires_at, ext: !!ce.ext_id } : null;
    a.files = one("SELECT COUNT(*) n FROM transfers t JOIN contracts c ON c.id = t.contract_id WHERE c.asset_id = ? AND c.consumer_org = ? AND t.status = 'done'", a.id, req.s.org_id).n;
  }
  res.json(rows);
});

// 費用（ODRL compensate）：從契約條件讀出計費方式；測試環境只產生計費紀錄，不實際收款
function feeOf(terms) {
  let ts = []; try { ts = typeof terms === 'string' ? JSON.parse(terms || '[]') : (terms || []); } catch { /* 無條件 */ }
  const t = ts.find((x) => x[2] === 'odrl:compensate' || x[0] === '費用');
  const text = t ? String(t[1]) : '免費';
  const amt = (re) => { const m = text.match(re); return m ? Number(m[1].replace(/,/g, '')) : null; };
  if (/免費/.test(text)) return { mode: 'free', text, amount: 0 };
  const per = amt(/每次(?:取得)?\s*NT\$\s*([\d,]+)/); if (per != null) return { mode: 'per', text, amount: per };
  const mon = amt(/每月\s*NT\$\s*([\d,]+)/); if (mon != null) return { mode: 'month', text, amount: mon };
  const yr = amt(/每年\s*NT\$\s*([\d,]+)/); if (yr != null) return { mode: 'year', text, amount: yr };
  return { mode: 'quote', text, amount: null };
}
const ntd = (n) => 'NT$' + Number(n).toLocaleString('en-US');
function billTx(id) {
  const t = one('SELECT t.audit, c.id cid, c.provider_org, c.consumer_org, a.title, a.terms FROM transfers t JOIN contracts c ON c.id = t.contract_id JOIN assets a ON a.id = c.asset_id WHERE t.id = ?', id);
  if (!t) return;
  const f = feeOf(t.terms);
  if (f.mode !== 'per') return;
  if (t.audit !== 'MATCHED') return log('billing', t.consumer_org, `${txNo(id)} 稽核不一致，依契約 ${ctNo(t.cid)} 暫不計費，待雙方查明`, txNo(id));
  log('billing', t.consumer_org, `計費紀錄 ${txNo(id)}：依契約 ${ctNo(t.cid)}「${t.title}」本次取得應付 ${ntd(f.amount)}（odrl:compensate；測試環境不實際收款）`, txNo(id));
}

function approve(id, auto) {
  const c = one('SELECT c.*, a.policy_days, a.title FROM contracts c JOIN assets a ON a.id = c.asset_id WHERE c.id = ?', id);
  if (!c || c.status !== 'pending') return;
  run(`UPDATE contracts SET status = 'active', decided_at = datetime('now'), expires_at = datetime('now', '+' || ? || ' days') WHERE id = ?`, c.policy_days, id);
  if (!c.terms) { const a = one('SELECT terms, version FROM assets WHERE id = ?', c.asset_id); run('UPDATE contracts SET terms = ?, version = ? WHERE id = ?', a.terms || '[]', a.version || 1, id); }
  const p = one('SELECT name FROM orgs WHERE id = ?', c.provider_org), u = one('SELECT name FROM orgs WHERE id = ?', c.consumer_org);
  log('contract', c.provider_org, `${p.name}${auto ? '（自動核准）' : ''}核准 ${u.name} 使用「${c.title}」，契約 ${ctNo(id)} 成立`, ctNo(id));
  if (c.renew_of) {
    run("UPDATE contracts SET status = 'superseded', ended_at = datetime('now') WHERE id = ? AND status = 'active'", c.renew_of);
    log('contract', c.consumer_org, `改簽完成：契約 ${ctNo(id)}（第 ${c.version || 1} 版條件）取代 ${ctNo(c.renew_of)}，舊契約退役`, ctNo(id));
  }
  const f = feeOf(one('SELECT terms FROM assets WHERE id = ?', c.asset_id)?.terms);
  if (f.mode === 'month' || f.mode === 'year') log('billing', c.consumer_org, `計費紀錄 ${ctNo(id)}：${u.name} 訂閱「${c.title}」，${f.mode === 'month' ? '每月' : '每年'} ${ntd(f.amount)}，自今日起算（測試環境不實際收款）`, ctNo(id));
  else if (f.mode === 'quote') log('billing', c.consumer_org, `${ctNo(id)}：「${c.title}」費用依雙方另訂報價，請雙方另行簽署報價單`, ctNo(id));
}

app.post('/api/contracts', auth, asRole('consumer'), (req, res) => {
  const a = one("SELECT * FROM assets WHERE id = ? AND status = 'published'", Number(req.body.asset_id));
  if (!a) return res.status(404).json({ error: '找不到這筆資料' });
  if (a.org_id === req.s.org_id) return res.status(400).json({ error: '不能申請自己組織發布的資料' });
  if (a.open) return res.status(400).json({ error: '這是開放資料，不需協商契約，請直接取用' });
  const open = one("SELECT id FROM contracts WHERE asset_id = ? AND consumer_org = ? AND status IN ('pending','active')", a.id, req.s.org_id);
  if (open) return res.status(400).json({ error: '已經有申請中或生效中的契約' });
  const purpose = String(req.body.purpose || '').slice(0, 200) || '未填寫';
  const note = String(req.body.note || '').trim().slice(0, 500);
  const r = run('INSERT INTO contracts (asset_id, consumer_org, provider_org, purpose, terms, version, note) VALUES (?,?,?,?,?,?,?)', a.id, req.s.org_id, a.org_id, purpose, a.terms || '[]', a.version || 1, note || null);
  const id = Number(r.lastInsertRowid);
  log('request', req.s.org_id, `${req.org.name} 申請使用「${a.title}」（用途：${purpose}）${note ? `，並附協商意見：${note}` : ''}`, ctNo(id));
  if (a.auto_approve && !note) setTimeout(() => approve(id, true), 4000); // 附協商意見的申請一律由提供者人工確認
  res.json({ id, no: ctNo(id), auto: !!a.auto_approve });
});

const REJECT_CODES = { CREDENTIAL: '資格或憑證不符', PURPOSE: '用途不符合規範', TERMS: '條件需要調整', UNAVAILABLE: '暫不開放', OTHER: '其他' };
app.get('/api/contracts', auth, async (req, res) => {
  await syncTcc();
  expireContracts();
  const where = isPart(req) ? '(c.provider_org = ? OR c.consumer_org = ?)' : `c.${req.s.role === 'provider' ? 'provider_org' : 'consumer_org'} = ?`;
  const args = isPart(req) ? [req.s.org_id, req.s.org_id] : [req.s.org_id];
  const rows = q(`SELECT c.*, a.title, a.policy_action, a.policy_days, a.source, COALESCE(a.version, 1) asset_version, p.name provider, u.name consumer,
    (SELECT n.id FROM contracts n WHERE n.renew_of = c.id AND n.status = 'pending') renewing FROM contracts c
    JOIN assets a ON a.id = c.asset_id JOIN orgs p ON p.id = c.provider_org JOIN orgs u ON u.id = c.consumer_org
    WHERE ${where} ORDER BY c.id DESC`, ...args).map(contractView);
  for (const c of rows) c.as = c.provider_org === req.s.org_id ? 'provider' : 'consumer';
  for (const c of rows) c.renew_of_no = c.renew_of ? ctNo(c.renew_of) : null;
  for (const c of rows) {
    const t = one('SELECT id, status, step, finished_at, records, audit FROM transfers WHERE contract_id = ? ORDER BY id DESC LIMIT 1', c.id);
    c.last = t ? { ...t, no: txNo(t.id) } : null;
  }
  res.json(rows);
});

// 開放資料：不經契約協商、DSP 與 EDR，直接向資料來源的公開 API 取得
app.get('/api/open/:id', auth, async (req, res) => {
  const a = one("SELECT a.*, o.name provider FROM assets a JOIN orgs o ON o.id = a.org_id WHERE a.id = ? AND a.open = 1 AND a.status = 'published'", Number(req.params.id));
  if (!a) return res.status(404).json({ error: '找不到這筆開放資料' });
  try {
    // 開放資料也要用「本單位自己的」TDX 會員金鑰；尚未設定時，測試環境改用示範金鑰
    let key = null;
    if (a.source === 'tdx_tra') {
      const org = one('SELECT name FROM orgs WHERE id = ?', req.s.org_id).name;
      const own = await secrets.get(org, 'tdx');
      if (own) key = { own: true, cred: own, scope: 'org-' + req.s.org_id, ...(await secrets.status(org, 'tdx')) };
      else if (sources.platformCred()) key = { own: false, cred: sources.platformCred(), scope: 'platform' };
      else return res.status(400).json({ error: '本單位尚未設定 TDX 金鑰。請由組織管理員到「成員 → 外部平臺金鑰」設定後再取用。' });
    }
    const d = a.source === 'tdx_tra' ? await sources.readTra(req.query.train, key.cred, key.scope) : await sources.read(a.source, await apiOf(a.id));
    log('open', req.s.org_id, `直接取用開放資料「${a.title}」${req.query.train ? `（車次 ${String(req.query.train).slice(0, 6)}）` : ''}，${d.rows.length} 筆${key ? (key.own ? '，使用本單位 TDX 金鑰' : '，使用測試環境示範金鑰') : ''}`, 'A' + a.id);
    if (req.query.download) {
      res.set('Content-Type', 'application/json; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="open-${a.id}.json"; filename*=UTF-8''${encodeURIComponent(a.title + '.json')}`);
      return res.send(JSON.stringify(d.rows, null, 2));
    }
    res.json({ title: a.title, provider: a.provider, url: d.url || a.api_url, label: d.label, total: d.rows.length, rows: d.rows.slice(0, 200), fetched_at: d.fetched_at || new Date().toISOString(), usage: key ? await sources.tdxUsage(key.scope) : null, key: key ? { own: key.own, id_mask: key.id_mask || null } : null });
  } catch (e) { res.status(502).json({ error: e.message || '開放資料來源暫時無法取得' }); }
});

// 契約成立後，下載依契約內容填好的《資料共享協議》Word 檔
// 協議內容：條件一律用契約簽署當時的版本（contracts.terms），之後提供者改條件不影響已成立的契約
const twTime = (x) => { const t = x ? new Date(String(x).replace(' ', 'T') + 'Z') : new Date(); return new Date(t.getTime() + 8 * 3600e3).toISOString().slice(0, 19).replace('T', ' '); };
function agreementK(c, consumer, consumer_did, no, from, to, signed) {
  let terms = []; try { terms = JSON.parse(c.cterms || c.terms || '[]'); } catch {}
  terms = terms.filter((t) => !(t[2] === 'odrl:compensate' || t[0] === '費用')); // 測試期間不呈現費用
  let schema = ''; try { const sc = JSON.parse(c.schema || 'null'); if (Array.isArray(sc) && sc.length) schema = sc.map((f) => f.name || f[0] || f).join('、'); } catch {}
  const k = { space: '交通資料空間', no, provider: c.provider, consumer, provider_did: c.provider_did || '', consumer_did: consumer_did || '',
    title: c.title, summary: c.summary, schema, from, to, purpose: c.purpose, terms, signed_at: signed };
  k.hash = agreement.hashOf(k);
  return k;
}
const contractK = (id) => one(`SELECT c.*, c.terms cterms, a.title, a.summary, a.schema, a.terms, p.name provider, p.did provider_did, u.name consumer, u.did consumer_did
    FROM contracts c JOIN assets a ON a.id = c.asset_id JOIN orgs p ON p.id = c.provider_org JOIN orgs u ON u.id = c.consumer_org WHERE c.id = ?`, Number(id));
const kOfContract = (c) => { const d = (x) => (x ? String(x).slice(0, 10) : '—');
  return agreementK(c, c.consumer, c.consumer_did, ctNo(c.id), d(c.decided_at || c.created_at), d(c.expires_at),
    (() => { const t = new Date(String(c.decided_at || c.created_at).replace(' ', 'T') + 'Z'); return new Date(t.getTime() + 8 * 3600e3).toISOString().slice(0, 19) + '+08:00'; })()); };
const viewer = (req) => req.s.name || req.s.username || '';

app.get('/api/contracts/:id/agreement.:fmt', auth, async (req, res) => {
  if (!['docx', 'html'].includes(req.params.fmt)) return res.status(404).json({ error: '找不到' });
  const c = contractK(req.params.id);
  if (!c || (c.provider_org !== req.s.org_id && c.consumer_org !== req.s.org_id)) return res.status(404).json({ error: '找不到契約' });
  if (!['active', 'expired', 'terminated', 'superseded', 'retired'].includes(c.status)) return res.status(400).json({ error: '契約尚未成立' });
  if (!agreement.available()) return res.status(503).json({ error: '尚未設定協議樣板' });
  const k = kOfContract(c);
  try {
    if (req.params.fmt === 'html') {
      const when = twTime();
      log('contract', req.s.org_id, `${req.org.name} ${viewer(req)} 下載契約 ${k.no} 的協議（PDF），契約雜湊值 ${k.hash.slice(0, 12)}…`, k.no);
      return res.type('html').send(await agreement.htmlWord(k, { file: `資料共享協議_${k.no}`, text: `${req.org.name}・${viewer(req)}・下載於 ${when}（臺北時間）・${k.no}` }, req.pathSite ? '/' + req.pathSite : ''));
    }
    const buf = await agreement.build(k);
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.set('Content-Disposition', `attachment; filename="agreement-${k.no}.docx"; filename*=UTF-8''${encodeURIComponent(`資料共享協議_${k.no}.docx`)}`);
    res.send(buf);
  } catch (e) { console.error('[agreement]', e); res.status(500).json({ error: '協議產生失敗' }); }
});

// 12/16 會前會：資料使用者在申請前就能看到完整協議（含準據法等固定條款），不只看到勾選的條件
app.get('/api/assets/:id/agreement-preview', auth, async (req, res) => {
  const a = one(`SELECT a.*, p.name provider, p.did provider_did FROM assets a JOIN orgs p ON p.id = a.org_id WHERE a.id = ? AND a.status = 'published'`, Number(req.params.id));
  if (!a || a.open) return res.status(404).json({ error: '找不到這筆資料' });
  if (!agreement.available()) return res.status(503).json({ error: '尚未設定協議樣板' });
  const me = one('SELECT name, did FROM orgs WHERE id = ?', req.s.org_id);
  const now = twTime();
  const k = agreementK({ ...a, purpose: String(req.query.purpose || '') || ((J0(a.terms, []).find((t) => t[2] === 'odrl:purpose') || [])[1]) || '依契約條件使用' },
    me.name, me.did, '（核准後產生）', '（核准日）', `（核准日起 ${a.policy_days} 天）`, '（核准時）');
  try {
    res.type('html').send(await agreement.html(k, { file: `資料共享協議_預覽_${a.title}`, draft: `申請前預覽（使用條件第 ${a.version || 1} 版）：契約尚未成立。若有不同意的條款，可在申請時寫下協商意見給資料提供者。`, text: `${me.name}・${viewer(req)}・預覽於 ${now}（臺北時間）・草稿` }));
  } catch (e) { console.error('[agreement]', e); res.status(500).json({ error: '協議產生失敗' }); }
});

// 改簽：資料使用者接受新版條件 → 成立新契約（新編號、新指紋），核准後舊契約退役；舊契約在此之前照原條件有效
app.post('/api/contracts/:id/renew', auth, asRole('consumer'), (req, res) => {
  const c = one("SELECT c.*, a.title, a.terms aterms, COALESCE(a.version, 1) av, a.auto_approve, a.status ast FROM contracts c JOIN assets a ON a.id = c.asset_id WHERE c.id = ? AND c.consumer_org = ? AND c.status = 'active'", Number(req.params.id), req.s.org_id);
  if (!c) return res.status(404).json({ error: '找不到生效中的契約' });
  if ((c.version || 1) >= c.av) return res.status(400).json({ error: '這份契約已經是最新版條件' });
  if (c.ast !== 'published') return res.status(400).json({ error: '資料提供者已將這份資料從目錄撤下，無法改簽' });
  if (one("SELECT id FROM contracts WHERE renew_of = ? AND status = 'pending'", c.id)) return res.status(400).json({ error: '已經送出改簽，等待資料提供者確認' });
  const r = run('INSERT INTO contracts (asset_id, consumer_org, provider_org, purpose, terms, version, renew_of) VALUES (?,?,?,?,?,?,?)', c.asset_id, c.consumer_org, c.provider_org, c.purpose, c.aterms || '[]', c.av, c.id);
  const id = Number(r.lastInsertRowid);
  log('request', req.s.org_id, `${req.org.name} 接受「${c.title}」第 ${c.av} 版條件，申請改簽（取代 ${ctNo(c.id)}）`, ctNo(id));
  if (c.auto_approve) setTimeout(() => approve(id, true), 4000);
  res.json({ id, no: ctNo(id) });
});
// 資料提供者連接器端保存的原始檔（模擬提供者自己的儲存空間；中介層看不到）
const srcFile = (c) => { const aid = c.asset_id || c.aid; const a = one('SELECT source, file_name FROM assets WHERE id = ?', aid); if (!a) return null;
  const ext = a.source === 'doc' ? (path.extname(a.file_name || '') || '.bin').toLowerCase() : '.json';
  const f = path.join(connDir(c.provider_org, 'source'), `asset${aid}${ext}`); return fs.existsSync(f) ? f : null; };
app.post('/api/contracts/:id/:act', auth, (req, res) => {
  const c = one('SELECT c.*, a.title, a.source FROM contracts c JOIN assets a ON a.id = c.asset_id WHERE c.id = ?', Number(req.params.id));
  if (!c) return res.status(404).json({ error: '找不到契約' });
  if (['fetch', 'stream'].includes(req.params.act) && ['doc', 'upload'].includes(c.source) && !srcFile(c)) return res.status(400).json({ error: '這份資料登錄的是提供者端的位置，測試環境不實際傳送。正式環境由提供者端連接器直接傳給您。' });
  const isP = ['provider', 'participant'].includes(req.s.role) && c.provider_org === req.s.org_id, isC = ['consumer', 'participant'].includes(req.s.role) && c.consumer_org === req.s.org_id;
  const act = req.params.act;
  if (act === 'approve' && isP && c.status === 'pending') { approve(c.id, false); return res.json({ ok: true }); }
  if (act === 'reject' && isP && c.status === 'pending') {
    const reason = String(req.body.reason || '').trim().slice(0, 200);
    if (!reason) return res.status(400).json({ error: '請寫下婉拒的理由，讓申請方知道可以怎麼調整' });
    // 對應 DSP ContractNegotiationTerminationMessage 的 dspace:code（分類）與 dspace:reason（文字）
    const code = REJECT_CODES[req.body.code] ? req.body.code : 'OTHER';
    run("UPDATE contracts SET status = 'rejected', reason = ?, reason_code = ?, decided_at = datetime('now') WHERE id = ?", reason, code, c.id);
    log('contract', c.provider_org, `${req.org.name} 婉拒「${c.title}」的使用申請 ${ctNo(c.id)}（${REJECT_CODES[code]}），理由：${reason}`, ctNo(c.id));
    return res.json({ ok: true });
  }
  if (act === 'terminate' && c.ext_id) return res.status(400).json({ error: '這份契約登錄在 TCC 中介層，請由中介層管理介面終止' });
  if (act === 'terminate' && (isP || isC) && c.status === 'active') {
    run("UPDATE contracts SET status = 'terminated', ended_at = datetime('now') WHERE id = ?", c.id);
    log('terminate', req.s.org_id, `${req.org.name} 終止契約 ${ctNo(c.id)}，之後的取用將被拒絕`, ctNo(c.id));
    for (const st of q(`${streamSql} WHERE s.contract_id = ? AND s.status IN ('started','suspended')`, c.id)) endStream(st, 'terminated', `契約 ${ctNo(c.id)} 已終止，中介層停止持續傳輸`);
    return res.json({ ok: true });
  }
  if (act === 'cancel' && isC && c.status === 'pending') {
    run("UPDATE contracts SET status = 'cancelled', ended_at = datetime('now') WHERE id = ?", c.id);
    return res.json({ ok: true });
  }
  if (act === 'fetch' && isC) return startTransfer(req, res, c);
  if (act === 'stream' && isC && c.status === 'active') return startStream(req, res, c);
  res.status(400).json({ error: '目前狀態無法執行這個動作' });
});

// ---------- 交換流程（模擬 EDC：確認契約 → DSP 協商 → EDR → 傳輸 → 指紋稽核） ----------
const STEP_MS = [1300, 1600, 1200, 1800, 1400];
function startTransfer(req, res, c) {
  const running = one("SELECT id FROM transfers WHERE contract_id = ? AND status = 'running'", c.id);
  if (running) return res.json({ id: running.id, no: txNo(running.id) });
  const r = run('INSERT INTO transfers (contract_id, step) VALUES (?, 1)', c.id);
  const id = Number(r.lastInsertRowid);
  res.json({ id, no: txNo(id) });
  runTransfer(id).catch((e) => { console.error(e); run("UPDATE transfers SET status = 'failed', message = ? WHERE id = ?", '傳輸失敗：' + e.message, id); });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function runTransfer(id) {
  const t = one('SELECT * FROM transfers WHERE id = ?', id);
  const c = one('SELECT c.*, a.title, a.source, a.id aid FROM contracts c JOIN assets a ON a.id = c.asset_id WHERE c.id = ?', t.contract_id);
  const consumer = one('SELECT name FROM orgs WHERE id = ?', c.consumer_org), provider = one('SELECT name FROM orgs WHERE id = ?', c.provider_org);
  const set = (step, extra = {}) => { const k = Object.keys(extra); run(`UPDATE transfers SET step = ?${k.map((x) => `, ${x} = ?`).join('')} WHERE id = ?`, step, ...k.map((x) => extra[x]), id); };
  if (c.ext_id && tcc.enabled()) return runTcc(id, c, consumer, provider, set);
  // ① 向中介層確認契約與交換資格
  await sleep(STEP_MS[0]);
  expireContracts();
  const now = one('SELECT status FROM contracts WHERE id = ?', c.id);
  if (now.status !== 'active') {
    run("UPDATE transfers SET status = 'denied', message = ?, finished_at = datetime('now') WHERE id = ?", `中介層查驗：契約 ${ctNo(c.id)} ${now.status === 'terminated' ? '已終止' : now.status === 'expired' ? '已到期' : '尚未生效'}，拒絕交換（403）`, id);
    log('deny', c.consumer_org, `拒絕 ${consumer.name} 以契約 ${ctNo(c.id)} 取用：契約不在有效狀態`, txNo(id));
    return;
  }
  const off = [c.provider_org, c.consumer_org].find((o) => IX && !IX.credValid(o));
  if (off) {
    const on = one('SELECT name FROM orgs WHERE id = ?', off).name;
    run("UPDATE transfers SET status = 'denied', message = ?, finished_at = datetime('now') WHERE id = ?", `中介層查驗：${on} 的會員憑證已被暫停或撤銷，拒絕交換（403）`, id);
    log('deny', c.consumer_org, `拒絕 ${consumer.name} 以契約 ${ctNo(c.id)} 取用：${on} 的會員憑證不在有效狀態`, txNo(id));
    return;
  }
  log('verify', c.consumer_org, `驗證 ${consumer.name} 連接器身分，契約 ${ctNo(c.id)} 有效，授權交換`, txNo(id));
  set(2);
  // ② DSP 協商
  await sleep(STEP_MS[1]);
  set(3, { message: 'agreement:' + crypto.randomUUID() });
  // ③ 一次性 EDR
  await sleep(STEP_MS[2]);
  set(4);
  // ④ 資料提供者連接器讀取來源並直接傳給資料使用者連接器（不經中介層）
  if (c.source === 'doc') {
    // 文件：原檔點對點傳送，雙方對檔案位元組算指紋
    const a = one('SELECT file_name FROM assets WHERE id = ?', c.aid);
    const ext = (path.extname(a.file_name || '') || '.bin').toLowerCase();
    const buf = fs.readFileSync(path.join(connDir(c.provider_org, 'source'), `asset${c.aid}${ext}`));
    const shaP = crypto.createHash('sha256').update(buf).digest('hex');
    await sleep(STEP_MS[3]);
    const file = path.join(connDir(c.consumer_org, 'received'), `${txNo(id)}${ext}`);
    fs.writeFileSync(file, buf);
    const got = fs.readFileSync(file);
    const shaC = crypto.createHash('sha256').update(got).digest('hex');
    set(5, { records: 1, bytes: got.length, file: path.basename(file), sha_p: shaP, sha_c: shaC, live: 0 });
    await sleep(STEP_MS[4]);
    const audit = shaP === shaC ? 'MATCHED' : 'MISMATCH';
    run("UPDATE transfers SET status = 'done', step = 6, audit = ?, finished_at = datetime('now') WHERE id = ?", audit, id);
    log('audit', c.consumer_org, `稽核 ${txNo(id)}：雙方檔案指紋${audit === 'MATCHED' ? '一致，結案' : '不一致，已通知雙方查明'}（文件 ${a.file_name}，${got.length} bytes）`, txNo(id));
    return;
  }
  let data;
  if (c.source.startsWith('upload')) {
    const f = path.join(connDir(c.provider_org, 'source'), `asset${c.aid}.json`);
    data = { rows: JSON.parse(fs.readFileSync(f, 'utf8')), live: false, label: '資料提供者上傳的檔案' };
  } else data = await sources.read(c.source, await apiOf(c.aid));
  const payload = JSON.stringify({ dataset: c.title, provider: provider.name, contract: ctNo(c.id), source: data.label, retrievedAt: new Date().toISOString(), count: data.rows.length, records: data.rows }, null, 2);
  const shaP = crypto.createHash('sha256').update(payload).digest('hex');
  await sleep(STEP_MS[3]);
  const file = path.join(connDir(c.consumer_org, 'received'), `${txNo(id)}.json`);
  fs.writeFileSync(file, payload);
  const got = fs.readFileSync(file);
  const shaC = crypto.createHash('sha256').update(got).digest('hex');
  set(5, { records: data.rows.length, bytes: got.length, file: path.basename(file), sha_p: shaP, sha_c: shaC, live: data.live ? 1 : 0 });
  // ⑤ 雙方回報指紋，中介層稽核
  await sleep(STEP_MS[4]);
  const audit = shaP === shaC ? 'MATCHED' : 'MISMATCH';
  run("UPDATE transfers SET status = 'done', step = 6, audit = ?, finished_at = datetime('now') WHERE id = ?", audit, id);
  log('audit', c.consumer_org, `稽核 ${txNo(id)}：雙方資料授權紀錄${audit === 'MATCHED' ? '一致，結案' : '不一致，已通知雙方查明'}（${data.rows.length} 筆）`, txNo(id));
  billTx(id);
}

// 真實交換：經 TCC Consumer 連接器 POST /exchange（約 30 秒），成功條件 live、SUCCEEDED、MATCHED
let tccBusy = false;
async function runTcc(id, c, consumer, provider, set) {
  const no = 'CT-' + c.ext_id;
  run("UPDATE transfers SET via = 'tcc' WHERE id = ?", id);
  const end = (status, message, extra = {}) => {
    const k = Object.keys(extra);
    run(`UPDATE transfers SET status = ?, message = ?, finished_at = datetime('now')${k.map((x) => `, ${x} = ?`).join('')} WHERE id = ?`, status, message, ...k.map((x) => extra[x]), id);
  };
  // ① 向中介層確認契約仍在有效清單
  let list;
  try { list = await tcc.contracts(); } catch (e) { end('failed', '無法連到資料使用者連接器查詢契約：' + (e.name === 'AbortError' ? '逾時' : e.message)); return; }
  if (!list.contracts.some((k) => Number(k.id) === c.ext_id)) {
    run("UPDATE contracts SET status = 'terminated', ended_at = datetime('now') WHERE id = ?", c.id);
    end('denied', `中介層查驗：契約 ${no} 不在有效契約清單，拒絕交換（403）`);
    log('deny', c.consumer_org, `拒絕 ${consumer.name} 以契約 ${no} 取用：契約不在有效狀態`, txNo(id));
    return;
  }
  log('verify', c.consumer_org, `驗證 ${consumer.name} 連接器身分，契約 ${no} 有效，授權交換`, txNo(id));
  if (tccBusy) { end('failed', '連接器正在處理另一筆交換，請稍候一兩分鐘再按一次。'); return; }
  tccBusy = true;
  set(2);
  // ②～④ 由 TCC Consumer 連接器實際執行協商、EDR、傳輸；畫面依時間推進
  const adv = [setTimeout(() => set(3), 6000), setTimeout(() => set(4), 14000)];
  let r;
  try { r = await tcc.exchange(c.ext_id); }
  catch (e) { r = { http: 0, success: false, x: {}, err: e }; }
  finally { adv.forEach(clearTimeout); tccBusy = false; }
  const x = r.x || {};
  const ids = { job_id: x.job_id || null, exchange_id: x.exchange_id || null };
  if (!r.success) {
    const msg = r.err ? (r.err.name === 'AbortError' ? '等待逾時（200 秒）。交換任務可能仍在執行，請稍後查看傳輸紀錄，不要重複送出。' : '連線失敗：' + r.err.message) : tcc.explain(r);
    end('failed', msg, ids);
    log('deny', c.consumer_org, `${consumer.name} 以契約 ${no} 交換未完成：${msg}`, txNo(id));
    return;
  }
  set(4, ids);
  const buf = Buffer.from(x.raw, 'utf8');
  const d = new Date(Date.now() + 8 * 3600000).toISOString();
  const file = `tms_events_${d.slice(0, 10).replace(/-/g, '')}_${d.slice(11, 19).replace(/:/g, '')}.json`;
  fs.writeFileSync(path.join(connDir(c.consumer_org, 'received'), file), buf);
  const shaC = crypto.createHash('sha256').update(buf).digest('hex');
  let records = null;
  try { const j = JSON.parse(x.raw); records = Array.isArray(j) ? j.length : (Object.values(j).find(Array.isArray) || [j]).length; } catch { /* 非 JSON 契約 */ }
  await sleep(300);
  set(5, { records, bytes: buf.length, file, sha_p: x.sha256 || '', sha_c: shaC, live: 1 });
  await sleep(400);
  const audit = x.audit === 'MATCHED' && (!x.sha256 || x.sha256 === shaC) ? 'MATCHED' : 'MISMATCH';
  run("UPDATE transfers SET status = 'done', step = 6, audit = ?, finished_at = datetime('now') WHERE id = ?", audit, id);
  log('audit', c.consumer_org, `稽核 ${txNo(id)}：雙方資料授權紀錄${audit === 'MATCHED' ? '一致，結案' : '不一致，已通知雙方查明'}（${records ?? '—'} 筆，${buf.length} bytes）`, txNo(id));
  billTx(id);
}

// ---------- 持續傳輸（DSP 非有限資料／EDC 拉取模式）：契約生效期間持續取用即時 API，權杖自動換新，每段時間彙整稽核 ----------
const WIN_S = Number(process.env.STREAM_WIN_S) || 60;         // 稽核彙整週期
const SIM_S = Number(process.env.STREAM_SIM_S) || 5;          // 示範來源的取用間隔
const TCC_S = Number(process.env.STREAM_TCC_S) || 300;        // 真實來源（TCC）的取用間隔，避免對真實服務造成負擔
const TOKEN_S = 60;                                           // 存取權杖（EDR）時效
const MAX_MIN = { sim: 120, tcc: 60 };                        // 安全上限：逾時自動暫停
const stNo = (id) => 'ST-' + (200000 + Number(id));
const shaOf = (b) => crypto.createHash('sha256').update(b).digest('hex');
const streamSql = `SELECT s.*, c.consumer_org, c.provider_org, c.id cid, c.ext_id, c.status cstatus, a.title, a.source, a.id aid, p.name provider, u.name consumer FROM streams s
  JOIN contracts c ON c.id = s.contract_id JOIN assets a ON a.id = c.asset_id JOIN orgs p ON p.id = c.provider_org JOIN orgs u ON u.id = c.consumer_org`;

function closeWindow(s, force) {
  const now = Date.now();
  if (!s.win_start || (!force && now - s.win_start < WIN_S * 1000)) return;
  if (s.w_calls > 0) {
    const audit = s.w_bad ? 'MISMATCH' : s.w_hp === s.w_hc ? 'MATCHED' : 'MISMATCH';
    run('INSERT INTO stream_windows (stream_id, win_start, win_end, calls, records, bytes, digest_p, digest_c, audit) VALUES (?,?,?,?,?,?,?,?,?)',
      s.id, new Date(s.win_start).toISOString(), new Date(now).toISOString(), s.w_calls, s.w_records, s.w_bytes, s.w_hp, s.w_hc, audit);
    if (audit !== 'MATCHED') log('audit', s.consumer_org, `稽核 ${stNo(s.id)}：此時段雙方指紋不一致，已通知雙方查明`, stNo(s.id));
  }
  run('UPDATE streams SET win_start = ?, w_calls = 0, w_records = 0, w_bytes = 0, w_hp = NULL, w_hc = NULL, w_bad = 0 WHERE id = ?', force ? null : now, s.id);
}
function endStream(s, status, message, byOrg) {
  closeWindow(s, true);
  run(`UPDATE streams SET status = ?, message = ?, ended_at = ${status === 'terminated' ? "datetime('now')" : 'ended_at'}, by_org = ? WHERE id = ?`, status, message, byOrg ?? null, s.id);
}
const streamBusy = new Set();
async function pollStream(s) {
  const now = Date.now();
  expireContracts();
  const cs = one('SELECT status FROM contracts WHERE id = ?', s.cid).status;
  const k = one('SELECT provider_org, consumer_org FROM contracts WHERE id = ?', s.cid);
  if (cs === 'active' && IX && (!IX.credValid(k.provider_org) || !IX.credValid(k.consumer_org))) {
    endStream(s, 'suspended', `中介層查驗：參與者的會員憑證已被暫停或撤銷，暫停持續傳輸（403）`);
    log('deny', s.consumer_org, `持續傳輸 ${stNo(s.id)} 暫停：參與者的會員憑證不在有效狀態`, stNo(s.id));
    return;
  }
  if (cs !== 'active') {
    endStream(s, 'terminated', `中介層查驗：契約 ${ctNo(s.cid)} ${cs === 'terminated' ? '已終止' : '已到期'}，停止持續傳輸（403）`);
    log('deny', s.consumer_org, `持續傳輸 ${stNo(s.id)} 停止：契約 ${ctNo(s.cid)} 不在有效狀態`, stNo(s.id));
    return;
  }
  const isTcc = !!(s.ext_id && tcc.enabled());
  if ((now - Date.parse(s.started_at.replace(' ', 'T') + 'Z')) / 60000 > MAX_MIN[isTcc ? 'tcc' : 'sim']) {
    endStream(s, 'suspended', `已持續 ${MAX_MIN[isTcc ? 'tcc' : 'sim']} 分鐘，測試環境自動暫停；按「恢復」可繼續`); return;
  }
  // 權杖快到期：向資料提供者連接器換新（EDC 的 EDR refresh），不必重新協商
  if (!s.token_exp || s.token_exp - now < 10000) run('UPDATE streams SET token_exp = ?, token_n = token_n + ? WHERE id = ?', now + TOKEN_S * 1000, s.token_exp ? 1 : 0, s.id);
  let buf, shaP, records, ok = true;
  if (isTcc) {
    if (tccBusy) { run('UPDATE streams SET next_at = ? WHERE id = ?', now + 30000, s.id); return; }
    tccBusy = true;
    let r; try { r = await tcc.exchange(s.ext_id); } catch (e) { r = { success: false, err: e }; } finally { tccBusy = false; }
    if (!r.success) { run('UPDATE streams SET fails = fails + 1, message = ?, next_at = ? WHERE id = ?', '最近一次取用未完成：' + (r.err ? r.err.message : tcc.explain(r)), now + TCC_S * 1000, s.id); return; }
    buf = Buffer.from(r.x.raw, 'utf8'); shaP = r.x.sha256 || shaOf(buf); ok = r.x.audit === 'MATCHED';
    try { const j = JSON.parse(r.x.raw); records = Array.isArray(j) ? j.length : (Object.values(j).find(Array.isArray) || [j]).length; } catch { records = null; }
  } else {
    let data;
    if (s.source.startsWith('upload')) data = { rows: JSON.parse(fs.readFileSync(path.join(connDir(s.provider_org, 'source'), `asset${s.aid}.json`), 'utf8')), label: '資料提供者上傳的檔案', live: false };
    else data = await sources.read(s.source, await apiOf(s.aid));
    buf = Buffer.from(JSON.stringify({ dataset: s.title, stream: stNo(s.id), contract: ctNo(s.cid), source: data.label, retrievedAt: new Date().toISOString(), count: data.rows.length, records: data.rows }));
    shaP = shaOf(buf); records = data.rows.length;
  }
  // 點對點送到資料使用者連接器（覆寫最新快照），雙方各自累積本時段的指紋
  const file = path.join(connDir(s.consumer_org, 'received'), `${stNo(s.id)}-latest.json`);
  fs.writeFileSync(file, buf);
  const shaC = shaOf(fs.readFileSync(file));
  const cur = one('SELECT * FROM streams WHERE id = ?', s.id);
  if (cur.status !== 'started') return;
  run(`UPDATE streams SET calls = calls + 1, records = records + ?, bytes = bytes + ?, last_at = datetime('now'), last_n = ?, live = ?, message = NULL,
    win_start = COALESCE(win_start, ?), w_calls = w_calls + 1, w_records = w_records + ?, w_bytes = w_bytes + ?, w_hp = ?, w_hc = ?, w_bad = w_bad + ?, next_at = ? WHERE id = ?`,
    records ?? 0, buf.length, records, isTcc ? 1 : 0, now, records ?? 0, buf.length, shaOf((cur.w_hp || '') + shaP), shaOf((cur.w_hc || '') + shaC), ok ? 0 : 1, now + (isTcc ? TCC_S : SIM_S) * 1000, s.id);
}
setInterval(() => {
  const now = Date.now();
  for (const s of q(`${streamSql} WHERE s.status = 'started'`)) {
    closeWindow(s, false);
    if (now >= (s.next_at || 0) && !streamBusy.has(s.id)) {
      streamBusy.add(s.id);
      pollStream(s).catch((e) => { console.error('[stream]', e.message); run('UPDATE streams SET fails = fails + 1, message = ?, next_at = ? WHERE id = ?', '取用失敗：' + e.message, now + 15000, s.id); })
        .finally(() => streamBusy.delete(s.id));
    }
  }
}, 1000).unref();

function streamView(s, req) {
  const tokenLeft = s.status === 'started' && s.token_exp ? Math.max(0, Math.round((s.token_exp - Date.now()) / 1000)) : null;
  return { id: s.id, no: stNo(s.id), contract_id: s.cid, contract_no: ctNo(s.cid), title: s.title, provider: s.provider, consumer: s.consumer, status: s.status, message: s.message,
    started_at: s.started_at, ended_at: s.ended_at, last_at: s.last_at, last_n: s.last_n, calls: s.calls, records: s.records, bytes: s.bytes, fails: s.fails, live: !!s.live || !!s.ext_id,
    interval_s: s.ext_id && tcc.enabled() ? TCC_S : SIM_S, win_s: WIN_S, token_left: tokenLeft, token_n: s.token_n, w_calls: s.w_calls, w_since: s.win_start ? new Date(s.win_start).toISOString() : null,
    as: s.provider_org === req.s.org_id ? 'provider' : 'consumer',
    windows: q('SELECT * FROM stream_windows WHERE stream_id = ? ORDER BY id DESC LIMIT 30', s.id) };
}
function startStream(req, res, c) {
  const open = one("SELECT id FROM streams WHERE contract_id = ? AND status IN ('started','suspended')", c.id);
  if (open) return res.status(400).json({ error: '這份契約已有持續傳輸，請到「傳輸」頁管理' });
  const r = run('INSERT INTO streams (contract_id, interval_s, token_exp) VALUES (?,?,?)', c.id, c.ext_id && tcc.enabled() ? TCC_S : SIM_S, Date.now() + TOKEN_S * 1000);
  const id = Number(r.lastInsertRowid);
  log('verify', c.consumer_org, `${req.org.name} 依契約 ${ctNo(c.id)} 開始持續傳輸 ${stNo(id)}（DSP 協商完成，取得存取權杖）`, stNo(id));
  res.json({ id, no: stNo(id) });
}
app.get('/api/streams', auth, (req, res) => {
  const where = isPart(req) ? '(c.provider_org = ? OR c.consumer_org = ?)' : `${req.s.role === 'provider' ? 'c.provider_org' : 'c.consumer_org'} = ?`;
  const args = isPart(req) ? [req.s.org_id, req.s.org_id] : [req.s.org_id];
  res.json(q(`${streamSql} WHERE ${where} ORDER BY s.id DESC LIMIT 50`, ...args).map((s) => streamView(s, req)));
});
app.get('/api/streams/:id/latest', auth, (req, res) => {
  const s = one(`${streamSql} WHERE s.id = ?`, Number(req.params.id));
  if (!s || s.consumer_org !== req.s.org_id) return res.status(404).json({ error: '找不到資料' });
  const f = path.join(connDir(s.consumer_org, 'received'), `${stNo(s.id)}-latest.json`);
  if (!fs.existsSync(f)) return res.json({ count: 0, rows: [] });
  let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return res.json({ count: 0, rows: [] }); }
  const rows = Array.isArray(j) ? j : Array.isArray(j.records) ? j.records : (Object.values(j).find(Array.isArray) || [j]);
  res.json({ count: rows.length, rows: rows.slice(0, 50), at: s.last_at });
});
app.post('/api/streams/:id/:act', auth, (req, res) => {
  const s = one(`${streamSql} WHERE s.id = ?`, Number(req.params.id));
  if (!s || (s.consumer_org !== req.s.org_id && s.provider_org !== req.s.org_id)) return res.status(404).json({ error: '找不到持續傳輸' });
  const act = req.params.act, who = req.org.name;
  if (act === 'suspend' && s.status === 'started') { endStream(s, 'suspended', `${who} 暫停`, req.s.org_id); log('terminate', req.s.org_id, `${who} 暫停持續傳輸 ${stNo(s.id)}`, stNo(s.id)); return res.json({ ok: true }); }
  if (act === 'resume' && s.status === 'suspended') {
    if (s.cstatus !== 'active') return res.status(400).json({ error: '契約已不在有效狀態，無法恢復' });
    run("UPDATE streams SET status = 'started', message = NULL, next_at = 0, started_at = datetime('now'), token_exp = ?, token_n = token_n + 1 WHERE id = ?", Date.now() + TOKEN_S * 1000, s.id);
    log('verify', req.s.org_id, `${who} 恢復持續傳輸 ${stNo(s.id)}（重新取得存取權杖）`, stNo(s.id)); return res.json({ ok: true });
  }
  if (act === 'terminate' && s.status !== 'terminated') { endStream(s, 'terminated', `${who} 終止`, req.s.org_id); log('terminate', req.s.org_id, `${who} 終止持續傳輸 ${stNo(s.id)}`, stNo(s.id)); return res.json({ ok: true }); }
  res.status(400).json({ error: '目前狀態無法執行這個動作' });
});

const transferSql = `SELECT t.*, c.consumer_org, c.provider_org, c.id cid, a.title, a.terms, p.name provider, u.name consumer FROM transfers t
  JOIN contracts c ON c.id = t.contract_id JOIN assets a ON a.id = c.asset_id JOIN orgs p ON p.id = c.provider_org JOIN orgs u ON u.id = c.consumer_org`;
const transferView = (t) => { if (!t) return t; const f = feeOf(t.terms); const { terms, ...rest } = t; return { ...rest, no: txNo(t.id), contract_no: ctNo(t.cid), fee: { ...f, charge: f.mode === 'per' && t.status === 'done' && t.audit === 'MATCHED' ? f.amount : 0 } }; };
function canSee(req, t) { return req.s.is_admin || t.consumer_org === req.s.org_id || t.provider_org === req.s.org_id; }

app.get('/api/transfers', auth, (req, res) => {
  const where = isPart(req) ? '(c.provider_org = ? OR c.consumer_org = ?)' : `${req.s.role === 'provider' ? 'c.provider_org' : 'c.consumer_org'} = ?`;
  const args = isPart(req) ? [req.s.org_id, req.s.org_id] : [req.s.org_id];
  res.json(q(`${transferSql} WHERE ${where} ORDER BY t.id DESC LIMIT 100`, ...args).map((t) => ({ ...transferView(t), as: t.provider_org === req.s.org_id ? 'provider' : 'consumer' })));
});
app.get('/api/transfers/:id', auth, (req, res) => {
  const t = one(`${transferSql} WHERE t.id = ?`, Number(req.params.id));
  if (!t || !canSee(req, t)) return res.status(404).json({ error: '找不到紀錄' });
  res.json(transferView(t));
});
function receivedFile(req, res) {
  const t = one(`${transferSql} WHERE t.id = ?`, Number(req.params.id));
  if (!t || t.consumer_org !== req.s.org_id || !t.file) { res.status(404).json({ error: '只有收到資料的資料使用者可以開啟' }); return null; }
  return { t, path: path.join(connDir(t.consumer_org, 'received'), t.file) };
}
app.get('/api/transfers/:id/download', auth, (req, res) => {
  const f = receivedFile(req, res); if (!f) return;
  res.download(f.path, f.t.via === 'tcc' ? f.t.file : `${f.t.title}_${txNo(f.t.id)}${path.extname(f.t.file) || '.json'}`);
});
app.get('/api/transfers/:id/preview', auth, async (req, res) => {
  const f = receivedFile(req, res); if (!f) return;
  if (/\.(pdf|docx)$/i.test(f.t.file)) {
    try { const d = await docmeta.draft(fs.readFileSync(f.path), f.t.file); return res.json({ source: `${f.t.provider} 提供的文件（${d.format}，${d.pages || '—'} 頁）`, retrievedAt: null, count: d.preview.length, file: f.t.file, doc: true, rows: d.preview.map((x, i) => ({ 段落: i + 1, 內容: x })) }); }
    catch (e) { return res.json({ source: '文件無法預覽：' + e.message, retrievedAt: null, count: 0, rows: [] }); }
  }
  let j; try { j = JSON.parse(fs.readFileSync(f.path, 'utf8')); } catch { return res.json({ source: '非 JSON 資料', retrievedAt: null, count: 0, rows: [] }); }
  const rows = Array.isArray(j) ? j : Array.isArray(j.records) ? j.records : (Object.values(j).find(Array.isArray) || [j]);
  const when = j.retrievedAt || (f.t.finished_at ? new Date(f.t.finished_at.replace(' ', 'T') + 'Z').toISOString() : null);
  res.json({ source: j.source || (f.t.via === 'tcc' ? `${f.t.provider} Real-Time Traffic Incident API（經資料空間交換）` : ''), retrievedAt: when, count: rows.length, file: f.t.file, rows: rows.slice(0, 50) });
});

// ---------- 資料提供者：發布資料 ----------
app.post('/api/source-test', auth, asRole('provider'), async (req, res) => {
  const b = req.body || {};
  const cfg = sources.cleanCfg(b.cfg);
  try {
    const d = await sources.readHttp(cfg, secOf(cfg.auth, b.secret || {}));
    const fields = [...new Set(d.rows.slice(0, 20).flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : [])))].slice(0, 40);
    res.json({ ok: true, count: d.rows.length, fields, sample: d.rows.slice(0, 3), ms: d.ms, url: d.url });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.get('/api/source-auth', auth, (req, res) => res.json(sources.AUTH_TYPES));
app.get('/api/sources', auth, (req, res) => res.json(Object.entries(sources.SOURCES).map(([k, v]) => ({ id: k, name: v, live: sources.isLive(k) }))));
app.get('/api/assets', auth, asRole('provider'), (req, res) => {
  const rows = q("SELECT * FROM assets WHERE org_id = ? AND status <> 'deleted' ORDER BY id DESC", req.s.org_id);
  for (const a of rows) {
    a.live = a.source === 'tcc' || sources.isLive(a.source);
    a.contracts = one("SELECT COUNT(*) c FROM contracts WHERE asset_id = ? AND status = 'active'", a.id).c;
    a.pending = one("SELECT COUNT(*) c FROM contracts WHERE asset_id = ? AND status = 'pending'", a.id).c;
  }
  res.json(rows);
});
const J0 = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
// 連接器在本機解析檔案：CSV 轉成資料列、推算欄位型別（只有欄位清單會進到資料目錄）
function parseCsv(txt) {
  const out = []; let row = [], cur = '', q = false;
  txt = txt.replace(/^\uFEFF/, '');
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x !== '')) out.push(row); row = []; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); if (row.some((x) => x !== '')) out.push(row); }
  if (out.length < 2) return [];
  const head = out[0].map((h, i) => h.trim() || `欄位${i + 1}`);
  return out.slice(1).map((r) => Object.fromEntries(head.map((h, i) => { const v = r[i] ?? ''; return [h, v !== '' && !isNaN(Number(v)) && /^-?\d/.test(v) ? Number(v) : v]; })));
}
function schemaOf(rows) {
  const keys = [...new Set(rows.slice(0, 500).flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : [])))];
  return keys.slice(0, 80).map((k) => {
    const vs = rows.slice(0, 500).map((r) => r[k]).filter((v) => v != null && v !== '');
    const type = !vs.length ? 'Char' : vs.every((v) => typeof v === 'number') ? 'Measure' : vs.every(Array.isArray) ? 'Geo'
      : vs.every((v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v)) ? 'Time' : new Set(vs.map(String)).size <= Math.max(6, vs.length / 4) ? 'Nominal' : 'Char';
    return { name: k, type };
  });
}
app.post('/api/assets', auth, asRole('provider'), async (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim().slice(0, 60);
  if (!title) return res.status(400).json({ error: '請填寫資料名稱' });
  let source = String(b.source || '');
  let rows = null;
  if (source === 'upload') {
    const txt = String(b.upload || '');
    if (String(b.fmt) === 'csv') rows = parseCsv(txt);
    else {
      try { rows = JSON.parse(txt); } catch { return res.status(400).json({ error: '上傳的檔案不是有效的 JSON' }); }
      if (!Array.isArray(rows)) rows = Array.isArray(Object.values(rows).find(Array.isArray)) ? Object.values(rows).find(Array.isArray) : [rows];
    }
    if (!rows.length) return res.status(400).json({ error: '檔案裡沒有資料列' });
  } else if (source === 'doc') {
    if (!/\.(pdf|docx)$/i.test(String(b.file_name || ''))) return res.status(400).json({ error: '只支援 PDF 或 Word（.docx）' });
  } else if (source === 'http') {
    var apiCfg = sources.cleanCfg(b.cfg);
    try { await sources.checkUrl(apiCfg.url); } catch (e) { return res.status(400).json({ error: e.message }); }
    apiCfg.ref = 'api-' + crypto.randomUUID();
    const sec = secOf(apiCfg.auth, b.secret || {});
    if (sec && !(sec.key || sec.client_id)) return res.status(400).json({ error: '請填寫金鑰' });
    if (sec) await secrets.set(apiCfg.ref, 'api', sec, req.s.username || '');
  } else if (!sources.SOURCES[source]) return res.status(400).json({ error: '請選擇資料來源' });
  const days = Math.min(365, Math.max(1, Number(b.days) || 30));
  const draft = b.draft !== false;
  const r = run(`INSERT INTO assets (org_id, title, summary, category, source, freq, policy_action, policy_days, policy_purpose, no_redistribute, auto_approve, published_at, status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?, datetime('now'), ?)`, req.s.org_id, title, String(b.summary || '').slice(0, 300), String(b.category || '其他').slice(0, 20), source,
    String(b.freq || '不定期').slice(0, 20), b.action === '可加值使用' ? '可加值使用' : '僅限下載', days, String(b.purpose || '').slice(0, 100), 1, b.auto ? 1 : 0, draft ? 'draft' : 'published');
  const id = Number(r.lastInsertRowid);
  const creds = (Array.isArray(b.creds) ? b.creds : ['MembershipCredential']).map(String).slice(0, 5);
  const terms = cleanTerms(b.terms);
  run('UPDATE assets SET creds = ?, terms = ?, period = ? WHERE id = ?', JSON.stringify(creds), JSON.stringify(terms), String(b.period || '').slice(0, 40), id);
  if (source === 'http') run('UPDATE assets SET api_cfg = ?, api_url = ? WHERE id = ?', JSON.stringify(apiCfg), apiCfg.url, id);
  if (source === 'http') {
    // 發布時試呼叫一次 API，記錄欄位結構與筆數（詮釋資料），資料本身不保存
    try { const d = await Promise.race([sources.readHttp(apiCfg, await secrets.get(apiCfg.ref, 'api').catch(() => null)), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 15000))]);
      if (d && Array.isArray(d.rows) && d.rows.length) run("UPDATE assets SET schema = ?, rows_n = ?, file_bytes = ? WHERE id = ?", JSON.stringify(schemaOf(d.rows)), d.rows.length, Buffer.byteLength(JSON.stringify(d.rows)), id);
    } catch {}
  }
  if (rows) {
    // 資料留在提供者端：只記錄欄位結構與筆數，不在主機存檔
    run('UPDATE assets SET schema = ?, file_name = ?, file_bytes = ?, rows_n = ? WHERE id = ?', JSON.stringify(schemaOf(rows)), String(b.file_name || '').slice(0, 120), Number(b.file_bytes) || Buffer.byteLength(String(b.upload || '')), Number(b.rows_n) || rows.length, id);
  }
  if (source === 'doc') {
    const info = b.docinfo && typeof b.docinfo === 'object' ? b.docinfo : {};
    const keep = { format: String(info.format || '').slice(0, 30), pages: Number(info.pages) || null, words: Number(info.words) || null, language: String(info.language || '').slice(0, 20),
      author: String(info.author || '').slice(0, 60), created: String(info.created || '').slice(0, 10), keywords: (Array.isArray(b.keywords) ? b.keywords : []).map((k) => String(k).slice(0, 20)).slice(0, 12),
      headings: (Array.isArray(info.headings) ? info.headings : []).map((k) => String(k).slice(0, 60)).slice(0, 10) };
    run("UPDATE assets SET file_name = ?, file_bytes = ?, rows_n = 1, doc = ?, category = '文件' WHERE id = ?", String(b.file_name).slice(0, 120), Number(b.file_bytes) || null, JSON.stringify(keep), id);
  }
  // 原始資料存到資料提供者連接器自己的儲存區，傳輸時由資料提供者連接器直接送給資料使用者
  if (rows) fs.writeFileSync(path.join(connDir(req.s.org_id, 'source'), `asset${id}.json`), JSON.stringify(rows));
  if (source === 'doc' && b.file_b64) {
    const ext = (path.extname(String(b.file_name)) || '.bin').toLowerCase();
    fs.writeFileSync(path.join(connDir(req.s.org_id, 'source'), `asset${id}${ext}`), Buffer.from(String(b.file_b64), 'base64'));
  }
  if (draft) log('publish', req.s.org_id, `${req.org.name} 建立「${title}」的資料說明草稿（尚未發布到目錄，中介層看不到）`, 'A' + id);
  else log('publish', req.s.org_id, `${req.org.name} 將「${title}」發布到資料目錄（只記錄資料說明，資料留在提供者端）`, 'A' + id);
  res.json({ id });
});
app.post('/api/assets/:id/:act', auth, asRole('provider'), async (req, res) => {
  const a = one('SELECT * FROM assets WHERE id = ? AND org_id = ?', Number(req.params.id), req.s.org_id);
  if (!a) return res.status(404).json({ error: '找不到資料' });
  if (req.params.act === 'delete') {
    // 刪除：只限草稿或已撤下；有生效中或待審的契約時不能刪
    if (a.status === 'published') return res.status(400).json({ error: '請先從資料目錄撤下，再刪除' });
    if (a.source === 'tcc') return res.status(400).json({ error: '這筆資料由中介層登錄，不能在這裡刪除' });
    const live = one("SELECT COUNT(*) c FROM contracts WHERE asset_id = ? AND status IN ('active','pending')", a.id).c;
    if (live) return res.status(400).json({ error: `還有 ${live} 份生效中或待審的契約，請先終止或婉拒後再刪除` });
    const anyC = one('SELECT COUNT(*) c FROM contracts WHERE asset_id = ?', a.id).c;
    for (const ext of ['.json', path.extname(a.file_name || '').toLowerCase()].filter(Boolean)) { try { fs.unlinkSync(path.join(connDir(a.org_id, 'source'), `asset${a.id}${ext}`)); } catch {} }
    if (a.api_cfg) { try { const ref = JSON.parse(a.api_cfg).ref; if (ref && secrets.del) await secrets.del(ref, 'api'); } catch {} }
    if (anyC) run("UPDATE assets SET status = 'deleted', api_cfg = NULL WHERE id = ?", a.id); // 保留歷史契約與稽核紀錄的對照
    else run('DELETE FROM assets WHERE id = ?', a.id);
    log('publish', a.org_id, `${req.org.name} 刪除「${a.title}」（原檔與連線設定已從本單位連接器移除）`, 'A' + a.id);
    return res.json({ ok: true });
  }
  if (req.params.act === 'unpublish') { run("UPDATE assets SET status = 'hidden' WHERE id = ?", a.id); log('publish', a.org_id, `${req.org.name} 將「${a.title}」從目錄撤下`, 'A' + a.id); }
  else if (req.params.act === 'publish') { run("UPDATE assets SET status = 'published', published_at = datetime('now') WHERE id = ?", a.id); log('publish', a.org_id, `${req.org.name} 經人工確認，將「${a.title}」的資料說明登錄到中介層資料目錄`, 'A' + a.id); }
  else if (req.params.act === 'meta') {
    const b = req.body || {};
    const title = String(b.title || a.title).trim().slice(0, 60) || a.title;
    const terms = Array.isArray(b.terms) ? cleanTerms(b.terms) : J0(a.terms, []);
    const creds = Array.isArray(b.creds) ? b.creds.map(String).slice(0, 5) : J0(a.creds, ['MembershipCredential']);
    // 12/16 會前會：使用條件改了就升版；既有契約維持簽署時的條件，並通知對方可選擇接受新條件或提前終止
    const days = Math.min(365, Math.max(1, Number(b.days) || a.policy_days));
    if (JSON.stringify(terms) !== JSON.stringify(J0(a.terms, [])) || days !== a.policy_days || JSON.stringify(creds) !== JSON.stringify(J0(a.creds, ['MembershipCredential']))) {
      const v = (a.version || 1) + 1;
      run('UPDATE assets SET version = ? WHERE id = ?', v, a.id);
      const act = q("SELECT c.id, c.consumer_org, o.name FROM contracts c JOIN orgs o ON o.id = c.consumer_org WHERE c.asset_id = ? AND c.status = 'active'", a.id);
      log('publish', a.org_id, `${req.org.name} 更新「${title}」的使用條件為第 ${v} 版；既有 ${act.length} 份契約維持原條件`, 'A' + a.id);
      const rd = [30, 60, 90].includes(Number(b.renew_days)) ? Number(b.renew_days) : 0;
      for (const c of act) {
        if (rd) run(`UPDATE contracts SET renew_due = datetime('now', '+${rd} days') WHERE id = ?`, c.id);
        log('contract', c.consumer_org, `通知 ${c.name}：「${title}」的使用條件已更新為第 ${v} 版。契約 ${ctNo(c.id)} 仍依簽署時的條件；` + (rd ? `資料提供者要求在 ${rd} 天內改簽，逾期契約將退役` : '可選擇改簽為新版條件，或照原條件用到期滿'), ctNo(c.id));
      }
      res.locals.changed = { version: v, affected: act.length };
    }
    run('UPDATE assets SET title = ?, summary = ?, freq = ?, policy_days = ?, terms = ?, creds = ?, auto_approve = ?, period = ? WHERE id = ?', title, String(b.summary ?? a.summary ?? '').slice(0, 300),
      String(b.freq || a.freq).slice(0, 20), Math.min(365, Math.max(1, Number(b.days) || a.policy_days)), JSON.stringify(terms), JSON.stringify(creds), b.auto == null ? a.auto_approve : (b.auto ? 1 : 0), String(b.period ?? a.period ?? '').slice(0, 40), a.id);
  }
  else if (req.params.act === 'auto') run('UPDATE assets SET auto_approve = ? WHERE id = ?', req.body.on ? 1 : 0, a.id);
  else return res.status(400).json({ error: '未知動作' });
  res.json({ ok: true, ...(res.locals.changed || {}) });
});

// ---------- 資料使用者：取得的資料集（依契約彙整） ----------
app.get('/api/datasets', auth, asRole('consumer'), (req, res) => {
  const rows = q(`SELECT c.id cid, a.id aid, a.title, a.summary, a.terms, a.creds, p.name provider, p.did provider_did, c.status, c.expires_at, c.ext_id,
      COUNT(t.id) files, MAX(t.finished_at) last, MAX(t.id) last_tid, SUM(t.records) records
    FROM contracts c JOIN assets a ON a.id = c.asset_id JOIN orgs p ON p.id = c.provider_org
    JOIN transfers t ON t.contract_id = c.id AND t.status = 'done'
    WHERE c.consumer_org = ? GROUP BY c.id ORDER BY last DESC`, req.s.org_id);
  res.json(rows.map((r) => ({ ...r, no: ctNo(r.cid) })));
});
app.get('/api/datasets/:cid/files', auth, asRole('consumer'), (req, res) => {
  res.json(q(`${transferSql} WHERE c.id = ? AND c.consumer_org = ? AND t.status = 'done' ORDER BY t.id DESC`, Number(req.params.cid), req.s.org_id).map(transferView));
});
// 資料提供者：資料樣本（資料留在本連接器，不上傳中心）
app.get('/api/assets/:id/sample', auth, asRole('provider'), async (req, res) => {
  const a = one('SELECT * FROM assets WHERE id = ? AND org_id = ?', Number(req.params.id), req.s.org_id);
  if (!a) return res.status(404).json({ error: '找不到資料' });
  let rows = [], label = '';
  try {
    if (a.source === 'upload' || a.source === 'doc') { label = `原檔存在本單位連接器（${a.file_name || '本地檔案'}），不會送到中介層`; }
    else if (a.source === 'tcc') {
      const t = one(`SELECT t.* FROM transfers t JOIN contracts c ON c.id = t.contract_id WHERE c.asset_id = ? AND t.status = 'done' ORDER BY t.id DESC LIMIT 1`, a.id);
      if (t) { const j = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'connectors', 'org' + one('SELECT consumer_org FROM contracts WHERE id = ?', t.contract_id).consumer_org, 'received', t.file), 'utf8')); rows = Array.isArray(j) ? j : (Object.values(j).find(Array.isArray) || []); label = `最近一次交換的內容（${t.finished_at} UTC）`; }
      else label = '尚未有交換紀錄；資料由 Real-Time Traffic Incident API 即時讀取';
    } else { const d = await sources.read(a.source, await apiOf(a.id)); rows = d.rows; label = d.label; }
  } catch (e) { label = '讀取失敗：' + e.message; }
  res.json({ label, count: rows.length, rows: rows.slice(0, 50) });
});
app.get('/api/assets/:id/transfers', auth, asRole('provider'), (req, res) => {
  res.json(q(`${transferSql} WHERE a.id = ? AND c.provider_org = ? ORDER BY t.id DESC LIMIT 100`, Number(req.params.id), req.s.org_id).map(transferView));
});

// ---------- 中介層營運台（/intermediary/） ----------
IX = ix.mount(app, { auth, asRole, q, one, run, log, ctNo, txNo, expireContracts, genPw, hashPw, didOf, store, contractK, kOfContract });

// ---------- 營運者（中介層）：總覽與帳號 ----------
app.get('/api/admin/overview', auth, asRole('operator'), (req, res) => {
  expireContracts();
  res.json({
    orgs: q(`SELECT o.*, (SELECT COUNT(*) FROM assets a WHERE a.org_id = o.id AND a.status = 'published') assets,
      (SELECT COUNT(*) FROM users u WHERE u.org_id = o.id) users FROM orgs o ORDER BY o.id`),
    stats: {
      assets: one("SELECT COUNT(*) c FROM assets WHERE status = 'published'").c,
      active: one("SELECT COUNT(*) c FROM contracts WHERE status = 'active'").c,
      transfers: one("SELECT COUNT(*) c FROM transfers WHERE status = 'done'").c,
      matched: one("SELECT COUNT(*) c FROM transfers WHERE audit = 'MATCHED'").c,
      denied: one("SELECT COUNT(*) c FROM transfers WHERE status = 'denied'").c
    },
    ledger: q('SELECT l.*, o.name org FROM ledger l LEFT JOIN orgs o ON o.id = l.org_id ORDER BY l.id DESC LIMIT 200')
  });
});
app.get('/api/admin/users', auth, asRole('operator'), (req, res) => {
  res.json(q('SELECT u.id, u.username, u.name, u.is_admin, u.active, u.last_login, u.must_change, o.name org FROM users u LEFT JOIN orgs o ON o.id = u.org_id ORDER BY u.id'));
});
app.post('/api/admin/users/:id/:act', auth, asRole('operator'), (req, res) => {
  const u = one('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return res.status(404).json({ error: '找不到帳號' });
  if (req.params.act === 'reset') { const pw = genPw(); run('UPDATE users SET pw = ?, must_change = 1 WHERE id = ?', hashPw(pw), u.id); store.save(u.id); run('DELETE FROM sessions WHERE user_id = ?', u.id); return res.json({ password: pw }); }
  if (req.params.act === 'toggle' && u.id !== req.s.user_id) { run('UPDATE users SET active = 1 - active WHERE id = ?', u.id); store.save(u.id); run('DELETE FROM sessions WHERE user_id = ?', u.id); return res.json({ ok: true }); }
  res.status(400).json({ error: '無法執行' });
});
app.post('/api/admin/reset', auth, asRole('operator'), (req, res) => {
  db.exec("DELETE FROM transfers; DELETE FROM contracts; DELETE FROM ledger WHERE kind NOT IN ('join','publish');");
  fs.rmSync(path.join(DATA_DIR, 'connectors'), { recursive: true, force: true });
  db.exec("DELETE FROM assets WHERE source = 'upload'");
  log('reset', null, '營運者清除所有試用紀錄（契約、傳輸、上傳資料）');
  res.json({ ok: true });
});

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use('/vendor/jszip.min.js', express.static(path.join(__dirname, '..', 'node_modules', 'jszip', 'dist', 'jszip.min.js'), { maxAge: '1d' }));
app.use('/vendor/docx-preview.min.js', express.static(path.join(__dirname, '..', 'node_modules', 'docx-preview', 'dist', 'docx-preview.min.js'), { maxAge: '1d' }));
app.use('/vendor/unpdf', express.static(path.join(__dirname, '..', 'node_modules', 'unpdf', 'dist'), { maxAge: '1d' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '5m', index: 'index.html' }));
app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

const PORT = Number(process.env.PORT || 8080);
(async () => {
  if (store.enabled()) {
    try { await store.init(); const n = await store.load(); console.log(`[store] 已從資料庫還原 ${n} 個帳號設定`); }
    catch (e) { console.error('[store] 無法連到帳號資料庫，改用設定檔帳號：', e.message); }
  }
  app.listen(PORT, () => console.log(`[testbed] 資料空間連接器測試環境啟動於 :${PORT}`));
})();

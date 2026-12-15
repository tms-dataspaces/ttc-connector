// 組織的外部平臺金鑰（例如 TDX）：由組織管理員自行輸入，只能寫入、不能讀出。
// 以 AES-256-GCM 加密後保存（有 DATABASE_URL 時存在資料庫，主機重啟仍在），只在本組織取用資料時於伺服器端解密使用，
// 不會回傳到畫面、不會交給中介層或其他組織。
const crypto = require('crypto');
const store = require('./store');
const KEY = crypto.createHash('sha256').update('org-secrets:' + (process.env.SECRETS_KEY || process.env.SEED_SECRET || crypto.randomBytes(32).toString('hex'))).digest();
const mem = new Map();
const k = (org, kind) => `secret-${kind}-${org}`;
const mask = (s) => (s.length <= 8 ? s.slice(0, 2) + '****' : s.slice(0, 4) + '****' + s.slice(-4));

function enc(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
function dec(e) {
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(e.iv, 'base64'));
  d.setAuthTag(Buffer.from(e.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(e.ct, 'base64')), d.final()]).toString('utf8'));
}
async function rec(org, kind) {
  if (mem.has(k(org, kind))) return mem.get(k(org, kind));
  const r = await store.kvGet(k(org, kind));
  mem.set(k(org, kind), r || null);
  return r || null;
}
// 給畫面看的狀態：不含金鑰本身
async function status(org, kind) {
  const r = await rec(org, kind);
  return r ? { set: true, id_mask: r.id_mask, updated_at: r.at, updated_by: r.by } : { set: false };
}
// 伺服器端使用：解密後的金鑰
async function get(org, kind) {
  const r = await rec(org, kind);
  if (!r) return null;
  try { return dec(r.enc); } catch { return null; }
}
async function set(org, kind, value, by) {
  const r = { enc: enc(value), id_mask: mask(String(value.client_id || '')), at: new Date().toISOString(), by };
  mem.set(k(org, kind), r);
  await store.kvSet(k(org, kind), r);
}
async function del(org, kind) {
  mem.set(k(org, kind), null);
  await store.kvSet(k(org, kind), null);
}
module.exports = { status, get, set, del };

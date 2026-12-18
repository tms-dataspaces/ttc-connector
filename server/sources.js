// 資料來源轉接：資料提供者連接器從這裡讀取資料。
// 有設定憑證時讀真實來源（TMS 事件服務、TDX、任意 JSON API），否則用示範產生器（標示為示範資料）。
const crypto = require('node:crypto');

const ROADS = [
  ['國道1號', '新北市汐止區', 121.6402, 25.0695], ['國道1號', '桃園市龜山區', 121.3631, 25.0283],
  ['國道1號', '臺中市大雅區', 120.6478, 24.2209], ['國道1號', '臺南市永康區', 120.2577, 23.0312],
  ['國道3號', '新北市深坑區', 121.6158, 25.0012], ['國道3號', '新竹縣寶山鄉', 121.0152, 24.7567],
  ['國道3號', '南投縣草屯鎮', 120.6932, 23.9805], ['國道5號', '宜蘭縣頭城鎮', 121.8193, 24.8599],
  ['台1線', '高雄市路竹區', 120.2614, 22.8571], ['台9線', '花蓮縣新城鄉', 121.6043, 24.1272],
  ['台61線', '彰化縣線西鄉', 120.4566, 24.1312], ['台88線', '高雄市大寮區', 120.4052, 22.5865],
  ['市民大道', '臺北市中正區', 121.5198, 25.0478], ['中港路', '臺中市西屯區', 120.6466, 24.1667],
  ['中華路', '臺南市東區', 120.2246, 22.9786], ['中正路', '桃園市桃園區', 121.3125, 24.9925]
];
const TYPES = [
  ['事故', '小客車追撞，佔用內側車道', 201], ['事故', '機車與小客車擦撞，佔用外側車道', 201],
  ['阻塞', '車多壅塞，車速約 20 公里', 122], ['道路施工', '路面刨鋪，封閉外側車道', 701],
  ['交通障礙', '車道上有掉落物', 61], ['交通管制', '活動交通管制', 401], ['號誌故障', '路口號誌故障，請小心通行', 1801]
];

function seeded(seed) {
  let h = crypto.createHash('sha256').update(String(seed)).digest();
  let i = 0;
  return () => { if (i >= 28) { h = crypto.createHash('sha256').update(h).digest(); i = 0; } const v = h.readUInt32BE(i); i += 4; return v / 4294967296; };
}
const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const tw = (d) => new Date(d.getTime() + (8 * 60 + d.getTimezoneOffset()) * 60000); // 轉台灣時間

function demoIncidents() {
  const now = new Date();
  const win = Math.floor(now.getTime() / 300000); // 每 5 分鐘更新一次
  const rnd = seeded('incident' + win);
  const n = 18 + Math.floor(rnd() * 10);
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = ROADS[Math.floor(rnd() * ROADS.length)], t = TYPES[Math.floor(rnd() * TYPES.length)];
    const happened = tw(new Date(now.getTime() - Math.floor(rnd() * 90) * 60000));
    const lon = +(r[2] + (rnd() - 0.5) * 0.02).toFixed(6), lat = +(r[3] + (rnd() - 0.5) * 0.02).toFixed(6);
    out.push({
      TMSEventID: `${fmt(happened).replace(/\D/g, '').slice(0, 8)}${String(win % 100000).padStart(5, '0')}${pad(i)}`,
      EventType: t[0], Description: `${r[0]} ${t[1]}`, RoadName: r[0], Area: r[1],
      Direction: rnd() > 0.5 ? 'Positive' : 'Negative', Event: t[2], Extent: Math.floor(rnd() * 3),
      AttributeType: '點', Coordinate: [lon, lat], HappenedTime: fmt(happened), UpdateTime: fmt(tw(now))
    });
  }
  return out.sort((a, b) => b.HappenedTime.localeCompare(a.HappenedTime));
}

function demoSpeed() {
  const now = new Date(), rnd = seeded('speed' + Math.floor(now.getTime() / 60000));
  const secs = [['國道1號', '五股—林口', 'N'], ['國道1號', '林口—桃園', 'S'], ['國道1號', '楊梅—湖口', 'S'], ['國道3號', '木柵—深坑', 'N'],
    ['國道3號', '關西—竹林', 'S'], ['國道5號', '坪林—頭城', 'S'], ['國道1號', '台中系統—南屯', 'N'], ['國道1號', '仁德—路竹', 'S']];
  return secs.map(([road, sec, dir]) => {
    const v = Math.round(35 + rnd() * 65);
    return { RoadName: road, Section: sec, Direction: dir, TravelSpeed: v, CongestionLevel: v < 40 ? '壅塞' : v < 60 ? '車多' : '順暢', UpdateTime: fmt(tw(now)) };
  });
}

function demoRooms() {
  const now = new Date(), rnd = seeded('rooms' + Math.floor(now.getTime() / 600000));
  const hotels = [['山嵐旅宿 礁溪館', '宜蘭縣礁溪鄉'], ['山嵐旅宿 日月潭館', '南投縣魚池鄉'], ['山嵐旅宿 墾丁館', '屏東縣恆春鎮'],
    ['山嵐旅宿 花蓮館', '花蓮縣花蓮市'], ['山嵐旅宿 阿里山館', '嘉義縣阿里山鄉'], ['山嵐旅宿 台東館', '臺東縣臺東市']];
  return hotels.map(([name, area]) => ({ HotelName: name, Area: area, Date: fmt(tw(now)).slice(0, 10), RoomsAvailable: Math.floor(rnd() * 24), ParkingAvailable: Math.floor(rnd() * 30), UpdateTime: fmt(tw(now)) }));
}

// TDX 權杖：依金鑰分開快取（平臺示範金鑰，或各組織自己的金鑰）
const tdxTokens = new Map();
const platformCred = () => (process.env.TDX_CLIENT_ID ? { client_id: process.env.TDX_CLIENT_ID, client_secret: process.env.TDX_CLIENT_SECRET } : null);
async function tdxAuth(cred = platformCred()) {
  const hit = tdxTokens.get(cred.client_id);
  if (hit && hit.exp > Date.now()) return hit.v;
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: cred.client_id, client_secret: cred.client_secret });
  const r = await fetch(process.env.TDX_AUTH_URL || 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token', { method: 'POST', body, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(r.status === 400 || r.status === 401 ? 'TDX 金鑰驗證失敗，請確認 Client ID 與 Client Secret' : 'TDX 認證失敗 ' + r.status);
  const j = await r.json();
  tdxTokens.set(cred.client_id, { v: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 });
  return j.access_token;
}

async function getJson(url, headers) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('來源回應 ' + r.status);
  return r.json();
}

// TDX 台鐵車次基本資料（開放資料 API）。台鐵時刻屬靜態資料（TDX 約每 4 小時同步一次來源），
// 因此一天只向 TDX 抓一次全部車次，存進資料庫；查單一車次直接從這份清單篩選，不再呼叫 TDX。
// 同時累計本月呼叫次數與傳輸量（基礎會員每月 3 點 ≈ 4,500 次或 450 MB），接近上限時在主機紀錄提醒。
const TDX_TRA = process.env.TDX_TRA_URL || 'https://tdx.transportdata.tw/api/basic/v2/Rail/TRA/GeneralTrainInfo';
const TRA_TTL = 24 * 3600 * 1000;
const TDX_LIMIT = { calls: 4500, bytes: 450 * 1024 * 1024 };
const traCaches = new Map(); // scope → { v, exp }
const store = () => require('./store');
const traRow = (t) => ({ TrainNo: t.TrainNo, TrainType: t.TrainTypeName?.Zh_tw, Direction: t.Direction === 0 ? '順行' : '逆行',
  From: t.StartingStationName?.Zh_tw, To: t.EndingStationName?.Zh_tw, DailyFlag: t.DailyFlag ? '每日行駛' : '非每日', BikeFlag: t.BikeFlag ? '可' : '否',
  WheelchairFlag: t.WheelchairFlag ? '有' : '無', Note: t.Note?.Zh_tw || '', UpdateTime: t.UpdateTime });
const month = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 7);
const usages = new Map(); // scope → 本月用量
const sfx = (scope) => (scope && scope !== 'platform' ? '-' + scope : '');
async function tdxUsage(scope = 'platform') {
  let u = usages.get(scope);
  if (!u || u.month !== month()) { u = (await store().kvGet('tdx-usage-' + month() + sfx(scope))) || { month: month(), calls: 0, bytes: 0 }; usages.set(scope, u); }
  return { ...u, limit: TDX_LIMIT, pct: Math.round(Math.max(u.calls / TDX_LIMIT.calls, u.bytes / TDX_LIMIT.bytes) * 100) };
}
async function countTdx(bytes, scope = 'platform') {
  await tdxUsage(scope); const u0 = usages.get(scope); u0.calls += 1; u0.bytes += bytes;
  await store().kvSet('tdx-usage-' + u0.month + sfx(scope), u0);
  const u = await tdxUsage(scope);
  if (u.pct >= 70) console.warn(`[tdx] 注意：${scope === 'platform' ? '示範金鑰' : scope} 本月已用約 ${u.pct}% 的基礎會員額度（${u.calls} 次、${(u.bytes / 1048576).toFixed(1)} MB）`);
}
// cred：要用哪一把金鑰（組織自己的，或平臺示範金鑰）；scope：快取與用量分開計算的範圍
async function traAll(cred = platformCred(), scope = 'platform') {
  const c0 = traCaches.get(scope);
  if (c0 && c0.exp > Date.now()) return c0.v;
  const saved = await store().kvGet('tdx-tra' + sfx(scope));
  if (saved && saved.at + TRA_TTL > Date.now()) { traCaches.set(scope, { v: saved.v, exp: saved.at + TRA_TTL }); return saved.v; }
  const url = `${TDX_TRA}?%24format=JSON`;
  const h = cred ? { Authorization: 'Bearer ' + await tdxAuth(cred) } : {};
  const r = await fetch(url, { headers: h, signal: AbortSignal.timeout(20000) });
  if (!r.ok) {
    if ([401, 403].includes(r.status)) throw new Error(cred ? 'TDX 拒絕了這組 API 金鑰，請確認 Client ID 與 Secret' : 'TDX 需要會員金鑰才能取用，請由組織管理員到「成員 → 外部平臺金鑰」設定本單位的 TDX 金鑰');
    if (r.status === 429) throw new Error('TDX 本月額度已用完或呼叫太頻繁，請稍後再試');
    throw new Error('來源回應 ' + r.status);
  }
  const text = await r.text();
  await countTdx(Buffer.byteLength(text), scope);
  const j = JSON.parse(text);
  const rows = (Array.isArray(j) ? j : (j.TrainInfos || [])).map(traRow).sort((a, b) => String(a.TrainNo).localeCompare(String(b.TrainNo), 'en', { numeric: true }));
  const v = { rows, live: true, url: url.replace('%24', '$'), label: 'TDX 台鐵車次基本資料（開放資料）', fetched_at: new Date().toISOString() };
  traCaches.set(scope, { v, exp: Date.now() + TRA_TTL });
  await store().kvSet('tdx-tra' + sfx(scope), { at: Date.now(), v });
  return v;
}
async function readTra(trainNo, cred, scope) {
  const no = String(trainNo || '').replace(/\D/g, '').slice(0, 6);
  const all = await traAll(cred === undefined ? platformCred() : cred, scope || 'platform');
  if (!no) return all;
  return { ...all, rows: all.rows.filter((r) => String(r.TrainNo) === no), url: `${TDX_TRA}/TrainNo/${no}?$format=JSON（由每日快取篩選）` };
}


// ── 通用 HTTP API 來源（類似 EDC 的 HttpData 資料位址）─────────────────────────────
// 提供者填 API 網址、認證方式與資料所在欄位；金鑰另外加密保存在本組織連接器（見 secrets.js），不進目錄、不給中介層。
// 安全：只允許 http/https、不跟隨轉址、擋內部網段（避免被拿來掃描主機內網）、15 秒逾時、回應 5 MB 上限。
const dns = require('node:dns').promises;
const net = require('node:net');
const AUTH_TYPES = { none: '不需認證', header: 'API Key（放在標頭）', query: 'API Key（放在網址參數）', bearer: 'Bearer Token', oauth2: 'OAuth 2.0（Client Credentials）' };
const MAX_BYTES = 5 * 1024 * 1024;
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}
async function checkUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw new Error('API 網址格式不正確'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('只支援 http 或 https 的 API 網址');
  if (u.username || u.password) throw new Error('請不要把帳密寫在網址裡，改用下方的認證方式');
  if (process.env.ALLOW_PRIVATE_SOURCES !== '1') {
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => { throw new Error('找不到這個網址的主機'); })).map((x) => x.address);
    if (!ips.length || ips.some(privateIp)) throw new Error('不能連到內部網路位址，請使用對外公開的 API 網址');
  }
  return u;
}
function cleanCfg(c = {}) {
  const auth = AUTH_TYPES[c.auth] ? c.auth : 'none';
  return {
    url: String(c.url || '').trim().slice(0, 500),
    auth,
    key_name: String(c.key_name || (auth === 'query' ? 'api_key' : 'X-API-Key')).replace(/[^\w-]/g, '').slice(0, 60),
    token_url: auth === 'oauth2' ? String(c.token_url || '').trim().slice(0, 500) : '',
    path: String(c.path || '').trim().replace(/[^\w.\[\]-]/g, '').slice(0, 100),
    ref: c.ref ? String(c.ref).replace(/[^\w-]/g, '').slice(0, 60) : undefined
  };
}
const oauthTokens = new Map();
async function oauthToken(cfg, sec) {
  const key = cfg.token_url + '|' + sec.client_id;
  const hit = oauthTokens.get(key);
  if (hit && hit.exp > Date.now()) return hit.v;
  await checkUrl(cfg.token_url);
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: sec.client_id || '', client_secret: sec.client_secret || '' });
  const r = await fetch(cfg.token_url, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`取得存取權杖失敗（${r.status}），請確認 Token 網址、Client ID 與 Secret`);
  const j = await r.json();
  if (!j.access_token) throw new Error('Token 網址沒有回傳 access_token');
  oauthTokens.set(key, { v: j.access_token, exp: Date.now() + (Math.max(60, Number(j.expires_in) || 300) - 30) * 1000 });
  return j.access_token;
}
function pick(j, p) {
  if (p) {
    let v = j;
    for (const k of p.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)) v = v == null ? undefined : v[k];
    if (v === undefined) throw new Error(`回應裡找不到「${p}」這個欄位`);
    j = v;
  }
  if (Array.isArray(j)) return j;
  if (j && typeof j === 'object') { const arr = Object.values(j).find(Array.isArray); return arr || [j]; }
  return [j];
}
// 讀取通用 API。cfg：設定（不含金鑰）；sec：解密後的金鑰（可為 null）
async function readHttp(cfg, sec) {
  cfg = cleanCfg(cfg);
  const u = await checkUrl(cfg.url);
  const headers = { Accept: 'application/json' };
  if (cfg.auth !== 'none' && !sec) throw new Error('這個來源需要金鑰，但連接器裡找不到，請重新設定');
  if (cfg.auth === 'header') headers[cfg.key_name || 'X-API-Key'] = sec.key;
  if (cfg.auth === 'query') u.searchParams.set(cfg.key_name || 'api_key', sec.key);
  if (cfg.auth === 'bearer') headers.Authorization = 'Bearer ' + sec.key;
  if (cfg.auth === 'oauth2') headers.Authorization = 'Bearer ' + await oauthToken(cfg, sec);
  const t0 = Date.now();
  let r;
  try { r = await fetch(u, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) }); } catch (e) { throw new Error(e.name === 'TimeoutError' ? 'API 超過 15 秒沒有回應' : '連不上這個 API（' + (e.cause?.code || e.message) + '）'); }
  if (!r.ok) throw new Error([401, 403].includes(r.status) ? `API 拒絕存取（${r.status}），請確認認證方式與金鑰` : `API 回應 ${r.status}`);
  if (Number(r.headers.get('content-length')) > MAX_BYTES) throw new Error('回應超過 5 MB，請改用分頁或篩選參數');
  const text = await r.text();
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('回應超過 5 MB，請改用分頁或篩選參數');
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('API 回傳的不是 JSON'); }
  const rows = pick(j, cfg.path);
  const shown = new URL(u); if (cfg.auth === 'query') shown.searchParams.set(cfg.key_name || 'api_key', '****');
  return { rows, live: true, label: `${shown.host} API（即時）`, url: shown.toString(), ms: Date.now() - t0, fetched_at: new Date().toISOString() };
}

// 依來源代碼讀資料；回傳 { rows, live, label }。source 為 http 時，api 為 { cfg, sec }
async function read(source, api) {
  if (source === 'http') return readHttp(api && api.cfg, api && api.sec);
  if (source === 'tdx_tra') {
    try { return await readTra(); } catch (e) {
      console.warn('[source] TDX 台鐵資料讀取失敗：', e.message);
      if (traCaches.get('platform')) return traCaches.get('platform').v;
      throw e;
    }
  }
  try {
    if (source === 'tms_event' && process.env.TMS_EVENT_URL && process.env.TMS_COOKIE) {
      const j = await getJson(process.env.TMS_EVENT_URL, { Cookie: process.env.TMS_COOKIE });
      return { rows: Array.isArray(j) ? j : (j.Data || j.data || j), live: true, label: 'TMS 事件服務（即時）' };
    }
    if (source === 'tms_event' && process.env.INCIDENT_JSON_URL) {
      const j = await getJson(process.env.INCIDENT_JSON_URL);
      return { rows: Array.isArray(j) ? j : (j.result?.records || j.records || j.data || j), live: true, label: '即時事故開放資料' };
    }
    if (source === 'tms_event' && process.env.TDX_CLIENT_ID && process.env.TDX_INCIDENT_URL) {
      const j = await getJson(process.env.TDX_INCIDENT_URL, { Authorization: 'Bearer ' + await tdxAuth() });
      return { rows: Array.isArray(j) ? j : (j.Newses || j.News || j.data || j), live: true, label: 'TDX 即時路況（即時）' };
    }
  } catch (e) {
    console.warn('[source] 即時來源讀取失敗，改用示範資料：', e.message);
  }
  if (source === 'speed') return { rows: demoSpeed(), live: false, label: '示範資料（每分鐘更新）' };
  if (source === 'rooms') return { rows: demoRooms(), live: false, label: '示範資料（每 10 分鐘更新）' };
  return { rows: demoIncidents(), live: false, label: '示範資料（每 5 分鐘更新）' };
}

function isLive(source) {
  if (source === 'http') return true;
  if (source === 'tdx_tra') return true;
  return source === 'tms_event' && !!((process.env.TMS_EVENT_URL && process.env.TMS_COOKIE) || process.env.INCIDENT_JSON_URL || (process.env.TDX_CLIENT_ID && process.env.TDX_INCIDENT_URL));
}

const SOURCES = {
  http: '連接 API（任何回傳 JSON 的 HTTP 端點）',
  tms_event: '交通事件（事故、施工、管制）',
  speed: '路段即時車速',
  tdx_tra: 'TDX 台鐵車次基本資料（開放資料）',
  upload: '自行上傳的 JSON 檔'
};

module.exports = { read, readHttp, cleanCfg, checkUrl, AUTH_TYPES, isLive, SOURCES, readTra, tdxUsage, tdxAuth, platformCred };

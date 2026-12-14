// 串接總監的 TCC Data Space V1.1 外部應用接口（Consumer :9443、Provider :8443）
// 依「TCC_V1.1_External_API」：GET /contracts 查有效契約、POST /exchange 執行真實交換。
// 交換由 Consumer 連接器自行認證、協商、取得資料並比對稽核；本程式只在伺服器端代呼叫（對方未開放 CORS）。
const CONSUMER = (process.env.TCC_CONSUMER_URL || '').replace(/\/$/, '');
const PROVIDER = (process.env.TCC_PROVIDER_URL || '').replace(/\/$/, '');
const ORIGIN = process.env.TCC_ORIGIN || CONSUMER;
const enabled = () => !!CONSUMER;

async function call(url, opt = {}, ms = 12000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, signal: ac.signal });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { /* 非 JSON */ }
    return { status: r.status, ok: r.ok, text, json };
  } finally { clearTimeout(timer); }
}

// 健康檢查：成功不代表交換成功
async function health(side) {
  const base = side === 'provider' ? PROVIDER : CONSUMER;
  if (!base) return { ok: false, text: '未設定' };
  try { const r = await call(base + '/__ttc_connector_health', {}, 8000); return { ok: r.ok && /_OK/.test(r.text), text: r.text.trim().slice(0, 60) }; }
  catch (e) { return { ok: false, text: e.name === 'AbortError' ? '逾時' : e.message }; }
}

// 有效契約：{ machine_id, contracts: [{ id, name, version, expires }] }
async function contracts() {
  const r = await call(CONSUMER + '/contracts');
  if (!r.ok || !r.json || !Array.isArray(r.json.contracts)) throw new Error(`查詢契約失敗（HTTP ${r.status}）`);
  return r.json;
}

// 執行交換：HTTPS 180 秒、Center 等待 420 秒；逾時後任務可能仍在執行，不自動重送
async function exchange(contractId) {
  const r = await call(CONSUMER + '/exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ contract_id: Number(contractId) })
  }, 200000);
  const x = r.json || {};
  const success = r.ok && x.live === true && x.state === 'SUCCEEDED' && x.audit === 'MATCHED' && typeof x.raw === 'string';
  return { http: r.status, success, x, text: r.text };
}

// 把對方的狀態碼翻成承辦人看得懂的說明
function explain(res) {
  const x = res.x || {}, code = x.state || x.error || x.code || '';
  if (res.http === 403) return '中介層或連接器拒絕這次交換（403）：來源未授權，或合約已不在有效狀態。';
  if (/BUSY/.test(code) || res.http === 409) return '連接器正在處理另一筆交換（BUSY），請稍候一兩分鐘再按一次。';
  if (/CENTER_REJECTED/.test(code)) return '中介層拒絕這次交換（CENTER_REJECTED），合約可能已終止或到期。';
  if (/UNCERTAIN/.test(code)) return '交換結果未確定（EXCHANGE_UNCERTAIN），任務可能仍在執行，請稍後查看傳輸紀錄，勿重複送出。';
  if (res.http >= 500) return `連接器回報錯誤（HTTP ${res.http}${code ? '，' + code : ''}），請稍後再試。`;
  if (x.audit && x.audit !== 'MATCHED') return `稽核結果為 ${x.audit}，雙方指紋不一致，資料不予採用。`;
  return `交換未完成（HTTP ${res.http}${code ? '，' + code : ''}）。`;
}

module.exports = { enabled, health, contracts, exchange, explain, CONSUMER, PROVIDER };

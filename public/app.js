// 資料空間連接器 測試環境：前端（無框架，hash 路由）
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
let me = null;
let SITE = { site: 'all', tcc: false };
const SITE_INFO = {
  provider: { org: '景翊科技（TomTom 代理）', title: '資料提供者連接器', color: '#0F766E', sub: '發布資料、審核申請、查看資料被取用的紀錄與稽核結果。' },
  consumer: { org: '運點科技', title: '資料使用者連接器', color: '#D97706', sub: '查詢有效契約、取得真實資料存入本機，並確認稽核一致。' },
  connector: { org: '', title: '雲端連接器', color: '#0E7490', sub: '' },
  intermediary: { org: '', title: '中介層營運台', color: '#0B3C5D', sub: '' }
};
let timers = [];
const clearTimers = () => { timers.forEach(clearInterval); timers = []; };

let AGR = null; // 主機是否已設定協議樣板
const BASE = (/^\/(provider|consumer|connector|intermediary)\//.exec(location.pathname) || [''])[0].replace(/\/$/, '');
async function api(url, opt = {}) {
  url = BASE + url;
  const r = await fetch(url, { method: opt.method || (opt.body ? 'POST' : 'GET'), headers: opt.body ? { 'Content-Type': 'application/json' } : {}, body: opt.body ? JSON.stringify(opt.body) : undefined });
  if (r.status === 401 && !url.endsWith('/api/login')) { me = null; renderLogin(); throw new Error('請先登入'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 403 && j.mustChange && me) { me.mustChange = true; renderSetPw(); }
  if (!r.ok) throw new Error(j.error || '發生錯誤');
  return j;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 2800); }
function modal(html, wide) {
  const m = $('#modal');
  m.innerHTML = `<div class="dialog ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m) closeModal(); };
  const f = m.querySelector('input,textarea,select,button'); if (f) f.focus();
  return m.firstElementChild;
}
const closeModal = () => { $('#modal').hidden = true; $('#modal').innerHTML = ''; };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
const time = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const date = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' }) : '—');

const ICON = {
  // 連接器圖示：依 IDSA Data Space Connector Report（2026）封面的連接器造型：上下兩個環、資料進出箭頭、中間資料符號
  conn: (sz = 24, c = 'currentColor') => `<svg width="${Math.round(sz * 0.66)}" height="${sz}" viewBox="0 0 42 64" fill="none" stroke="${c}" stroke-width="2.6" aria-hidden="true"><rect x="3" y="17.3" width="36" height="26.6" rx="2.6"/><path d="M12.4 26.5V11.6a9.25 9.25 0 0 1 18.5 0v5.7"/><path d="M12.4 43.9v8.5a9.25 9.25 0 0 0 18.5 0V31"/><path d="M8.2 26.3h8.4l-4.2 4.6z" fill="${c}" stroke="none"/><path d="M26.7 31.2h8.4l-4.2-4.6z" fill="${c}" stroke="none"/><path d="M17.3 22.4v9.2M21 22.4v9.2M24.7 22.4v9.2M16.6 34.4h8.8M16.6 38h8.8" stroke-width="2.2"/></svg>`,
  plug: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 9h10v5a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4z"/><path d="M10 9V4M14 9V4M12 18v3"/></svg>',
  search: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8A97A8" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  out: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H4"/></svg>',
  check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
  x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>'
};

const STATUS = {
  pending: ['warn', '等待核准'], active: ['ok', '生效中'], rejected: ['bad', '未核准'], terminated: ['bad', '已終止'],
  expired: ['', '已到期'], cancelled: ['', '已撤回'], superseded: ['', '已改簽'], retired: ['bad', '已退役']
};
const tag = (st) => { const [c, t] = STATUS[st] || ['', st]; return `<span class="tag ${c}"><i></i>${t}</span>`; };
const auditTag = (t) => t.status === 'done' ? (t.audit === 'MATCHED' ? '<span class="tag ok">比對一致 ✔</span>' : '<span class="tag bad">指紋不一致</span>')
  : t.status === 'denied' ? '<span class="tag bad">拒絕交換</span>' : t.status === 'failed' ? '<span class="tag bad">失敗</span>' : '<span class="tag warn">進行中</span>';

const NAV = {
  consumer: [['home', '首頁'], ['catalog', '資料目錄'], ['contracts', '我的契約'], ['transfers', '傳輸紀錄']],
  provider: [['home', '首頁'], ['assets', '我的發布'], ['requests', '待審申請'], ['contracts', '契約'], ['transfers', '傳輸紀錄']],
  operator: [['home', '總覽'], ['ledger', '交換紀錄'], ['orgs', '參與者'], ['users', '帳號管理']]
};
const ROLE_NAME = { consumer: '資料使用者', provider: '資料提供者', operator: '資料空間營運' };

// ---------- 登入 ----------
// 登入頁背景：點陣波浪（資料流動意象）
function waveSvg() {
  let d = '';
  for (let k = 0; k < 26; k++) for (let i = 0; i <= 70; i++) {
    const x = i * 10, t = i / 70, y = 120 + k * 15 + Math.sin(t * 5.2 + k * 0.23) * (60 + k * 3) + t * t * 140 - k * k * 0.25;
    const a = (0.15 + 0.85 * Math.sin(Math.PI * t) * (1 - k / 30)).toFixed(2);
    d += `<circle cx="${x}" cy="${y.toFixed(1)}" r="${(1.1 + t * 0.9).toFixed(2)}" fill-opacity="${a}"/>`;
  }
  return `<svg class="wave" viewBox="0 0 700 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="wg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22D3EE"/><stop offset="1" stop-color="#10B981"/></linearGradient></defs><g fill="url(#wg)">${d}</g></svg>`;
}
function renderLogin() {
  clearTimers();
  const si = SITE_INFO[SITE.site];
  document.body.className = si ? SITE.site : 'operator';
  app.innerHTML = `
  <div class="login">
    <section class="art art2">
      ${waveSvg()}
      <div class="lbrand"><span class="bt"><b>交通資料空間</b><small>TAIWAN MOBILITY DATA SPACE</small></span></div>
      <div class="hero">
        <div class="connglow">${SITE.site === 'intermediary' ? `<img src="${BASE}/ix-icon.png" alt="" width="132" height="132">` : ICON.conn(120, '#38BDF8')}</div>
        <div class="htxt">${SITE.site === 'intermediary' ? '<b>中介層營運台 <i class="pbadge lg">Prototype</i></b><span>Data Space Intermediary</span>' : '<b>雲端連接器 <i class="pbadge lg">Prototype</i></b><span>Cloud Data Space Connector</span>'}</div>
      </div>
    </section>
    <section class="formside">
      <form id="lf" autocomplete="on">
        <div><div class="tenant">${SITE.site === 'intermediary' ? `<span class="hexlogo sm" style="background:${si.color}"><img src="${BASE}/ix-icon-white.png" alt="" width="22" height="22"></span>交通資料空間・中介層（由管理機構營運）` : SITE.site === 'connector' ? `<span class="hexlogo sm" style="background:${si.color}">${ICON.conn(18, '#fff')}</span>交通資料空間・參與者雲端連接器` : si ? `<span class="hexlogo sm" style="background:${si.color}">${ICON.conn(18, '#fff')}</span>${esc(si.org)}・${si.title.replace('連接器', '')}` : '資料空間營運'}</div><h1 style="font-size:28px;margin-top:14px">${SITE.site === 'intermediary' ? '登入中介層營運台' : '登入雲端連接器'}</h1><div class="muted">${SITE.site === 'intermediary' ? '使用營運者帳號登入；參與者請到雲端連接器' : '使用資料空間管理機構核發的組織帳號登入'}</div></div>
        <div class="field"><label for="u">帳號</label><input id="u" name="username" autocomplete="username" required></div>
        <div class="field"><label for="p">密碼</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>
        <div class="err" id="le" role="alert"></div>
        <button class="btn" style="background:${si ? si.color : '#0B3C5D'}">登入</button>
        <div class="pnote"><b>這是測試版（Prototype）</b>用來體驗資料空間的流程，不是定版的連接器功能。資料不會上傳到中介層，中介層只記錄資料的名稱、說明和使用條件。</div>
        <small class="faint">忘記密碼或需要新帳號，請洽資料空間管理機構。</small>
      </form>
    </section>
  </div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    $('#le').textContent = '';
    try { await api('/api/login', { body: { username: $('#u').value, password: $('#p').value } }); tempPw = $('#p').value; sessionStorage.removeItem('guide-open-participant'); history.replaceState(null, '', location.pathname + '#/home'); await boot(); }
    catch (err) { $('#le').textContent = err.message; }
  };
}

// ---------- 外框 ----------
function shell(page, inner, badges = {}) {
  const role = me.role;
  document.body.className = role;
  const both = me.org && me.org.canProvide && me.org.canConsume;
  const roleCtl = both
    ? `<div class="switch" role="group" aria-label="切換身分"><button data-role="consumer" class="${role === 'consumer' ? 'on' : ''}">資料使用者</button><button data-role="provider" class="${role === 'provider' ? 'on' : ''}">資料提供者</button></div>`
    : `<span class="pill">${ROLE_NAME[role]}</span>`;
  app.innerHTML = `
  <header class="top">
    <div class="logo">${ICON.plug}</div>
    <span class="brand">${role === 'operator' ? '資料空間營運台' : SITE_INFO[SITE.site] ? SITE_INFO[SITE.site].title : '資料空間連接器'}</span>
    <span class="online" id="online"><i></i>已連上中介層</span>
    <span class="spacer"></span>
    <div class="who"><span class="org">${esc(me.org ? me.org.name : me.name)}</span>${roleCtl}
      <button class="iconbtn" id="acct" aria-label="帳號設定" title="${esc(me.name)}（${esc(me.username)}）">${esc(me.username)}</button>
      <button class="iconbtn" id="logout" aria-label="登出" title="登出">${ICON.out}</button></div>
  </header>
  <div class="shell">
    <nav class="side" aria-label="主選單">
      ${NAV[role].map(([k, t]) => `<a href="#/${k}" data-gl="${t}" class="${page === k ? 'on' : ''}">${t}${badges[k] ? `<span class="badge">${badges[k]}</span>` : ''}</a>`).join('')}
      <div class="foot">${role === 'operator' ? '營運台只看得到紀錄與指紋，看不到資料內容。' : `連接器身分<br><span class="mono" style="word-break:break-all">${esc(me.org.did)}</span>`}</div>
    </nav>
    <main class="main" id="main">${inner}</main>
  </div>`;
  app.querySelectorAll('[data-role]').forEach((b) => (b.onclick = async () => {
    if (b.dataset.role === me.role) return;
    await api('/api/role', { body: { role: b.dataset.role } }); me.role = b.dataset.role; location.hash = '#/home'; route();
  }));
  $('#logout').onclick = async () => { await api('/api/logout', { body: {} }).catch(() => {}); me = null; location.hash = ''; renderLogin(); };
  $('#acct').onclick = accountDialog;
  checkOnline();
}
let onlineAt = 0, onlineVal = null;
async function checkOnline() {
  const draw = (v) => { const el = $('#online'); if (!el || !v) return; el.classList.toggle('off', !v.ok); el.title = v.text || '';
    el.innerHTML = `<i></i>${v.ok ? `已連上${g('中介層')}` : '連接器未回應'}`; };
  draw(onlineVal);
  if (Date.now() - onlineAt < 30000) return;
  onlineAt = Date.now();
  try { onlineVal = await api('/api/status'); draw(onlineVal); } catch { /* 忽略 */ }
}
const head = (title, hint, right = '') => `<div class="head"><h1>${title}</h1>${right}</div><p class="hint">${hint}</p>`;

function accountDialog() {
  const d = modal(`<h2>帳號設定</h2><p class="muted">${esc(me.name)}（${esc(me.username)}）${me.org ? '・' + esc(me.org.name) : ''}</p>
    <form id="pf" class="stack">
      <div class="field"><label for="c1">目前密碼</label><input id="c1" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="c2">新密碼</label><input id="c2" type="password" autocomplete="new-password" minlength="8" required><span class="help">至少 8 個字元</span></div>
      <div class="err" id="pe"></div>
      <div class="acts"><button type="button" class="btn ghost" id="cx">取消</button><button class="btn">更改密碼</button></div>
    </form>`);
  $('#cx', d).onclick = closeModal;
  $('#pf', d).onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/password', { body: { current: $('#c1').value, next: $('#c2').value } }); closeModal(); toast('密碼已更改'); }
    catch (err) { $('#pe').textContent = err.message; }
  };
}

// 第一次登入（或密碼被重設後）：先設定自己的密碼才能使用
let tempPw = '';
function renderSetPw() {
  document.body.className = 'loginpage';
  app.innerHTML = `<main class="setpw"><div class="card setpwcard">
    <div class="setpwlogo">${ICON.conn(40, '#0E7490')}</div>
    <h1>設定您的密碼</h1>
    <p class="muted">${esc(me.name)}（${esc(me.username)}）${me.org ? '・' + esc(me.org.name) : ''}<br>這是您第一次登入（或密碼剛被重設），請先改成只有您知道的密碼。之後就用新密碼登入。</p>
    <form id="sp" class="stack">
      <div class="field" ${tempPw ? 'hidden' : ''}><label for="s0">臨時密碼</label><input id="s0" type="password" autocomplete="current-password" ${tempPw ? '' : 'required'}></div>
      <div class="field"><label for="s1">新密碼</label><input id="s1" type="password" autocomplete="new-password" minlength="8" required><span class="help">至少 8 個字元，不能和臨時密碼相同</span></div>
      <div class="field"><label for="s2">再輸入一次新密碼</label><input id="s2" type="password" autocomplete="new-password" minlength="8" required></div>
      <div class="err" id="se"></div>
      <div class="acts"><button type="button" class="btn ghost" id="sout">登出</button><button class="btn">設定密碼並進入</button></div>
    </form></div></main>`;
  $('#s1').focus();
  $('#sout').onclick = async () => { await api('/api/logout', { body: {} }).catch(() => {}); me = null; tempPw = ''; location.hash = ''; renderLogin(); };
  $('#sp').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#s1').value !== $('#s2').value) { $('#se').textContent = '兩次輸入的新密碼不一樣'; return; }
    try {
      await api('/api/password', { body: { current: tempPw || $('#s0').value, next: $('#s1').value } });
      tempPw = ''; me = await api('/api/me'); toast('密碼已設定完成'); location.hash = '#/home'; route();
    } catch (err) { $('#se').textContent = err.message; }
  };
}

// ---------- 路由 ----------
async function route() {
  clearTimers();
  if (!$('#modal').hidden) closeModal();
  if (!me) return renderLogin();
  if (me.mustChange) return renderSetPw();
  const page = (location.hash.replace(/^#\/?/, '') || 'home').split('?')[0];
  if (['requests', 'data', 'catalog', 'transfers', 'audit', 'contracts'].includes(page)) localStorage.setItem('seen-' + page, '1');
  if (/tab=usage/.test(location.hash)) localStorage.setItem('seen-usage', '1');
  const views = SITE.site === 'intermediary' && me.role === 'operator' ? IXV
    : me.role === 'operator' ? { home: opHome, ledger: opLedger, orgs: opOrgs, users: opUsers }
    : me.role === 'participant' ? { home: xHome, catalog: xCatalog, assets: xAssets, exchange: xAssets, dataset: pDataset, data: cData, received: xAssets, contracts: xContracts, transfers: xTransfers, requests: xTransfers, audit: xAudit, members: xMembers }
    : me.role === 'provider' ? { home: pExchange, exchange: pExchange, dataset: pDataset, requests: pRequests2, data: pData }
      : { home: cExchange, exchange: cExchange, requests: cRequests, data: cData };
  const v = views[page] || views.home;
  try { await v(page in views ? page : 'home'); } catch (e) { if (me) toast(e.message); }
}
window.addEventListener('hashchange', route);
async function badgesFor() {
  if (me.role !== 'provider') return {};
  const h = await api('/api/home');
  return { requests: h.pending };
}

// ---------- 資料使用者 ----------
async function cHome(page) {
  const h = await api('/api/home');
  shell(page, `
    ${head(`${esc(me.org.name)}，您好`, '這是貴單位的資料空間連接器。從目錄找到需要的資料，申請並經資料提供者核准後，就能直接取得資料。')}
    <div class="stats">
      <div class="stat"><b>${h.catalog}</b><span>目錄中可申請的資料</span></div>
      <div class="stat"><b>${h.pending}</b><span>等待核准的申請</span></div>
      <div class="stat"><b>${h.active}</b><span>生效中的契約</span></div>
      <div class="stat"><b>${h.received}</b><span>已收到的資料</span></div>
    </div>
    ${h.active ? `<div class="next"><div><h2>有 ${h.active} 份契約可以取得資料</h2><div class="muted">按「取得資料」，連接器會自動完成協商、傳輸與稽核。</div></div><a class="btn" href="#/contracts">前往我的契約</a></div>`
      : `<div class="next"><div><h2>第一步：找到需要的資料</h2><div class="muted">目錄只有資料的說明與使用條件，資料本身仍留在資料提供者。</div></div><a class="btn" href="#/catalog">前往資料目錄</a></div>`}`);
}

async function cCatalog(page) {
  shell(page, `${head('資料目錄', '這裡列出各資料提供者發布的資料說明。看過使用條件後按「申請使用」，資料提供者核准後契約就會成立。')}
    <label class="search">${ICON.search}<input id="kw" placeholder="搜尋資料名稱、資料提供者或類別，例如：交通事件" aria-label="搜尋資料目錄"></label>
    <div id="list"></div>`);
  const draw = async () => {
    const rows = (await api('/api/catalog?q=' + encodeURIComponent($('#kw').value))).filter((a) => !a.own);
    $('#list').innerHTML = rows.length ? `<div class="grid2">${rows.map((a) => `
      <article class="card dataset">
        <div class="row" style="justify-content:space-between"><h2>${esc(a.title)}</h2>${a.live ? '<span class="tag ok">即時來源</span>' : ''}</div>
        <div class="by">${esc(a.provider)}・${esc(a.category)}</div>
        <p>${esc(a.summary)}</p>
        <dl class="kv"><dt>使用條件</dt><dd>${esc(a.policy_action)}・${a.policy_days} 天</dd><dt>更新頻率</dt><dd>${esc(a.freq)}</dd>${a.policy_purpose ? `<dt>適用用途</dt><dd>${esc(a.policy_purpose)}</dd>` : ''}</dl>
        ${a.contract && ['pending', 'active'].includes(a.contract.status)
          ? `<div class="row">${tag(a.contract.status)}<a class="btn ghost sm" href="#/contracts">查看契約 ${esc(a.contract.no)}</a></div>`
          : `<button class="btn" data-apply="${a.id}" data-title="${esc(a.title)}" data-days="${a.policy_days}" data-action="${esc(a.policy_action)}" data-provider="${esc(a.provider)}">申請使用</button>`}
      </article>`).join('')}</div>` : '<div class="card empty">找不到符合的資料，換個關鍵字試試。</div>';
    $('#list').querySelectorAll('[data-apply]').forEach((b) => (b.onclick = () => applyDialog(b.dataset, draw)));
  };
  let deb; $('#kw').oninput = () => { clearTimeout(deb); deb = setTimeout(draw, 250); };
  await draw();
}

function applyDialog(a, done) {
  const d = modal(`<h2>申請使用「${esc(a.title)}」</h2>
    <p class="muted">資料提供者：${esc(a.provider)}・使用條件：${esc(a.action)}、${esc(a.days)} 天</p>
    <form id="af" class="stack">
      <div class="field"><label for="pu">使用目的</label><textarea id="pu" maxlength="200" placeholder="例如：導航路線即時避開事故路段" required></textarea><span class="help">資料提供者會依使用目的決定是否核准。</span></div>
      <div class="err" id="ae"></div>
      <div class="acts"><button type="button" class="btn ghost" id="cx">取消</button><button class="btn">送出申請</button></div>
    </form>`);
  $('#cx', d).onclick = closeModal;
  $('#af', d).onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/contracts', { body: { asset_id: a.apply, purpose: $('#pu').value } });
      closeModal(); toast(r.auto ? `已送出申請 ${r.no}，資料提供者設定為自動核准，稍候即生效` : `已送出申請 ${r.no}，等待資料提供者核准`);
      done();
    } catch (err) { $('#ae').textContent = err.message; }
  };
}

const FETCH_STEPS = [
  ['1. 向中介層確認契約與交換資格', '中介層查驗身分與契約，但不經手資料'],
  ['2. 兩端連接器依契約自動協商（DSP）', '雙方連接器依國際標準協定自動談妥條件'],
  ['3. 取得一次性存取權杖（EDR）', '權杖只能用在這份契約，有時效'],
  ['4. 直接傳輸資料（不經中介層）', '資料由資料提供者連接器直接送到本單位'],
  ['5. 雙方回報資料授權紀錄、中介層稽核', '雙方各自回報 SHA-256 指紋，由中介層比對']
];
function stepsHtml(t) {
  return `<ol class="steps">${FETCH_STEPS.map(([n, s], i) => {
    const k = i + 1;
    let cls = '', dot = k;
    if (t.status === 'denied' && k === 1) { cls = 'fail'; dot = ICON.x; }
    else if (t.status === 'done' || t.step > k) { cls = 'done'; dot = ICON.check; }
    else if (t.status === 'running' && t.step === k) cls = 'now';
    return `<li class="${cls}"><span class="dot">${dot}</span><span>${n}<small>${s}</small></span></li>`;
  }).join('')}</ol>`;
}
function resultHtml(t) {
  if (t.status === 'denied') return `<div class="result bad"><div><div class="big">取用被拒絕</div><div>${esc(t.message)}</div></div></div>`;
  if (t.status === 'failed') return `<div class="result bad"><div><div class="big">傳輸失敗</div><div>${esc(t.message)}</div></div></div>`;
  if (t.status !== 'done') return '';
  if (t.via === 'tcc') return `<div class="result ok"><div style="flex:1;min-width:240px"><div class="big">已收到 ${t.records ?? '—'} 筆，存入${g('本機資料夾')}</div>
    <div class="mono" style="margin:4px 0">connector/inbox/${esc(t.file)}</div>
    <div>${t.audit === 'MATCHED' ? `${g('中介層')}${g('比對一致', '比對雙方資料授權紀錄一致')}，交換結案。` : '雙方指紋不一致，已通知雙方查明。'} <span class="tag ok">真實資料</span></div>
    <div class="fp mono">${g('資料授權紀錄', '指紋')} ${esc((t.sha_c || '').slice(0, 32))}…・${(t.bytes / 1024).toFixed(1)} KB</div>
    <div class="fp mono">${g('job')} ${esc(t.job_id || '—')}・exchange ${esc(t.exchange_id || '—')}</div></div>
    <button class="btn ghost sm" data-preview="${t.id}">看資料</button><a class="btn sm" href="${BASE}/api/transfers/${t.id}/download">下載檔案</a></div>`;
  return `<div class="result ok"><div style="flex:1;min-width:240px"><div class="big">已收到 ${t.records} 筆，存入本單位連接器</div>
    <div>${t.audit === 'MATCHED' ? '中介層比對雙方指紋一致，交換完成。' : '雙方指紋不一致，已通知雙方查明。'} ${t.live ? '<span class="tag ok">即時來源</span>' : '<span class="tag">示範資料</span>'}</div>
    <div class="fp mono">${g('資料授權紀錄', '指紋')} ${esc((t.sha_c || '').slice(0, 32))}…</div></div>
    <button class="btn ghost sm" data-preview="${t.id}">看資料</button><a class="btn sm" href="${BASE}/api/transfers/${t.id}/download">下載檔案</a></div>`;
}

async function cContracts(page) {
  const rows = await api('/api/contracts');
  shell(page, `${head('我的契約', '契約生效後，按「取得資料」就會由連接器自動完成後續步驟。契約一旦被終止，就無法再取得資料。')}
    <div class="list">${rows.length ? rows.map((c) => `
      <div class="item" id="c${c.id}">
        <div class="grow"><div class="t">${esc(c.no)} ${tag(c.status)}</div>
          <div class="s">${esc(c.title)}｜${esc(c.provider)}${c.expires_at && c.status === 'active' ? `｜有效至 ${date(c.expires_at)}` : ''}${c.last ? `｜上次取得 ${time(c.last.finished_at)}` : ''}</div></div>
        <div class="acts">
          ${c.status === 'active' || c.status === 'terminated' || c.status === 'expired' ? `<button class="btn${c.status === 'active' ? '' : ' ghost'}" data-fetch="${c.id}">取得資料</button>` : ''}
          ${c.status === 'pending' ? `<button class="btn ghost sm" data-cancel="${c.id}">撤回申請</button>` : ''}
        </div>
      </div>`).join('') : '<div class="card empty">還沒有任何契約。<br><a class="btn" href="#/catalog">前往資料目錄</a></div>'}</div>`);
  $('#main').querySelectorAll('[data-fetch]').forEach((b) => (b.onclick = () => fetchFlow(b.dataset.fetch)));
  $('#main').querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = async () => { await api(`/api/contracts/${b.dataset.cancel}/cancel`, { body: {} }); route(); }));
  if (rows.some((c) => c.status === 'pending')) timers.push(setInterval(async () => {
    const now = await api('/api/contracts');
    if (now.some((c) => { const o = rows.find((x) => x.id === c.id); return o && o.status !== c.status; })) { toast('契約狀態已更新'); route(); }
  }, 2000));
}

async function fetchFlow(cid) {
  const c = (await api('/api/contracts')).find((x) => String(x.id) === String(cid));
  const d = modal(`<h2>取得資料</h2><p class="muted">${esc(c.no)}｜${esc(c.title)}｜${esc(c.provider)}${c.ext_id ? '<br>這是真實交換，連接器需要約 30 秒完成認證、協商與傳輸，請勿關閉視窗。' : ''}</p><div id="fx"></div><div class="acts"><button class="btn ghost" id="cx">關閉</button></div>`);
  $('#cx', d).onclick = () => { clearTimers(); closeModal(); route(); };
  const { id } = await api(`/api/contracts/${cid}/fetch`, { body: {} });
  const tick = async () => {
    const t = await api('/api/transfers/' + id);
    $('#fx').innerHTML = stepsHtml(t) + resultHtml(t);
    const pv = $('#fx [data-preview]'); if (pv) pv.onclick = () => preview(pv.dataset.preview);
    if (t.status !== 'running') clearTimers();
  };
  await tick();
  timers.push(setInterval(tick, 500));
}

const LABEL = { EndTime: '預計結束', StartPoint: '起點座標', EndPoint: '終點座標', Location: '位置碼', Event: '事件碼', AttributeType: '型態', Extent: '範圍', TMSEventID: '事件編號', EventType: '類型', Description: '說明', RoadName: '道路', Area: '行政區', Direction: '方向', HappenedTime: '發生時間', UpdateTime: '更新時間',
  Coordinate: '座標', Section: '路段', TravelSpeed: '車速 (km/h)', CongestionLevel: '路況', HotelName: '旅宿', Date: '日期', RoomsAvailable: '可訂房數', ParkingAvailable: '停車位' };
const PREF = ['HappenedTime', 'EventType', 'RoadName', 'Area', 'Direction', 'Description', 'EndTime', 'Section', 'TravelSpeed', 'CongestionLevel', 'HotelName', 'RoomsAvailable', 'ParkingAvailable', 'UpdateTime'];
async function preview(id) {
  const p = await api(`/api/transfers/${id}/preview`);
  const all = [...new Set(p.rows.flatMap((r) => Object.keys(r)))];
  const keys = [...PREF.filter((k) => all.includes(k)), ...all.filter((k) => !PREF.includes(k) && !LABEL[k])].slice(0, 7);
  const cell = (v) => esc(Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v ? JSON.stringify(v) : v);
  const d = modal(`<h2>收到的資料</h2><p class="muted">${p.file ? `<span class="mono">connector/inbox/${esc(p.file)}</span><br>` : ''}共 ${p.count} 筆・來源：${esc(p.source)}・取得時間 ${p.retrievedAt ? new Date(p.retrievedAt).toLocaleString('zh-TW', { hour12: false }) : '—'}${p.count > p.rows.length ? `・顯示前 ${p.rows.length} 筆` : ''}</p>
    <div class="scroll" style="max-height:60vh"><table class="tbl"><thead><tr>${keys.map((k) => `<th>${esc(LABEL[k] || k)}</th>`).join('')}</tr></thead>
    <tbody>${p.rows.map((r) => `<tr>${keys.map((k) => `<td>${cell(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="acts"><a class="btn ghost" href="${BASE}/api/transfers/${id}/download">下載檔案</a><button class="btn" id="cx">關閉</button></div>`, true);
  $('#cx', d).onclick = closeModal;
}

// ---------- 傳輸紀錄（兩種身分共用） ----------
async function transfers(page) {
  const rows = await api('/api/transfers');
  const isC = me.role === 'consumer';
  const badges = await badgesFor();
  shell(page, `${head('傳輸紀錄', isC ? '每一次取得資料的紀錄。中介層會比對雙方回報的資料授權紀錄，一致才算完成。' : '每一次資料被取用的紀錄。資料由本單位連接器直接送出，中介層只比對指紋、不經手資料。')}
    ${rows.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>編號</th><th>時間</th><th>資料</th><th>${isC ? '資料提供者' : '資料使用者'}</th><th>筆數</th><th>${g('稽核')}</th>${isC ? '<th></th>' : ''}</tr></thead><tbody>
      ${rows.map((t) => `<tr><td class="mono">${esc(t.no)}<div class="faint" style="font-size:13px">${esc(t.contract_no)}</div></td><td>${time(t.started_at)}</td><td>${esc(t.title)}</td><td>${esc(isC ? t.provider : t.consumer)}</td>
        <td>${t.records ?? '—'}</td><td>${auditTag(t)}${t.sha_p ? `<div class="fp mono" title="資料提供者 ${esc(t.sha_p)}&#10;資料使用者 ${esc(t.sha_c)}">${esc(t.sha_p.slice(0, 12))}…</div>` : t.message && t.status !== 'running' ? `<div class="fp">${esc(t.message)}</div>` : ''}</td>
        ${isC ? `<td>${t.status === 'done' ? `<button class="btn ghost sm" data-preview="${t.id}">看資料</button>` : ''}</td>` : ''}</tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">還沒有傳輸紀錄。</div>'}`, badges);
  $('#main').querySelectorAll('[data-preview]').forEach((b) => (b.onclick = () => preview(b.dataset.preview)));
}

// ---------- 資料提供者 ----------
async function pHome(page) {
  const h = await api('/api/home');
  shell(page, `
    ${head(`${esc(me.org.name)}，您好`, '這是貴單位的資料空間連接器。資料本身一直留在貴單位，目錄上只有說明與使用條件；誰能取用、能用多久，都由您決定。')}
    <div class="stats">
      <div class="stat"><b>${h.assets}</b><span>已發布到目錄</span></div>
      <div class="stat"><b>${h.pending}</b><span>待審的使用申請</span></div>
      <div class="stat"><b>${h.active}</b><span>生效中的契約</span></div>
      <div class="stat"><b>${h.sent}</b><span>已送出的資料</span></div>
    </div>
    ${h.pending ? `<div class="next"><div><h2>有 ${h.pending} 件使用申請等您決定</h2><div class="muted">核准後契約即成立，對方就能透過連接器取得資料。</div></div><a class="btn" href="#/requests">前往待審申請</a></div>`
      : h.assets ? `<div class="next"><div><h2>目前沒有待審的申請</h2><div class="muted">您也可以再發布一筆資料，讓其他單位申請使用。</div></div><a class="btn" href="#/assets?new">發布新資料</a></div>`
        : `<div class="next"><div><h2>第一步：發布一筆資料到目錄</h2><div class="muted">只會記錄資料的說明與使用條件，資料本身留在貴單位。</div></div><a class="btn" href="#/assets?new">發布新資料</a></div>`}`, { requests: h.pending });
}

// 刪除資料集：只限草稿或已撤下；原檔與 API 連線設定一併從本單位連接器移除
function deleteAsset(a) {
  const d = modal(`<h2>刪除「${esc(a.title)}」？</h2><p class="muted">這份資料集目前${a.status === 'hidden' ? '已從資料目錄撤下' : '是草稿'}，${g('中介層')}與其他參與者都看不到。刪除後，詮釋資料、使用條件，以及存在本單位連接器的原檔或 API 連線設定都會移除，無法復原。若曾有契約，契約與稽核紀錄仍會保留。</p><div class="err" id="de"></div>
    <div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn danger" id="go">刪除</button></div>`);
  $('#cx', d).onclick = closeModal;
  $('#go', d).onclick = async () => { try { await api(`/api/assets/${a.id}/delete`, { body: {} }); closeModal(); toast('已刪除'); location.hash = me.role === 'participant' ? '#/assets' : '#/exchange'; route(); } catch (e) { $('#de', d).textContent = e.message; } };
}
async function pAssets(page) {
  const rows = await api('/api/assets');
  shell(page, `${head('我的發布', '發布到目錄的只有資料說明與使用條件。資料留在貴單位的連接器，只有在契約有效時才會送出。', '<button class="btn" id="new">發布新資料</button>')}
    <div class="list">${rows.length ? rows.map((a) => `
      <div class="item"><div class="grow"><div class="t">${esc(a.title)} ${a.status === 'published' ? '<span class="tag ok"><i></i>已發布</span>' : '<span class="tag">已撤下</span>'}${a.live ? '<span class="tag a">即時來源</span>' : ''}</div>
        <div class="s">${esc(a.policy_action)}・${a.policy_days} 天・${esc(a.freq)}｜生效契約 ${a.contracts} 份${a.pending ? `・待審 ${a.pending} 件` : ''}｜${a.auto_approve ? '自動核准' : '人工核准'}</div></div>
        <div class="acts">${a.status === 'published' ? `<button class="btn ghost sm" data-un="${a.id}">從目錄撤下</button>` : `<button class="btn sm" data-re="${a.id}">重新發布</button> <button class="btn danger sm" data-del="${a.id}">刪除</button>`}</div></div>`).join('')
      : '<div class="card empty">還沒有發布任何資料。</div>'}</div>`, await badgesFor());
  $('#new').onclick = publishDialog;
  $('#main').querySelectorAll('[data-un]').forEach((b) => (b.onclick = async () => { await api(`/api/assets/${b.dataset.un}/unpublish`, { body: {} }); toast('已從目錄撤下'); route(); }));
  $('#main').querySelectorAll('[data-re]').forEach((b) => (b.onclick = async () => { await api(`/api/assets/${b.dataset.re}/publish`, { body: {} }); toast('已重新發布'); route(); }));
  $('#main').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteAsset(rows.find((a) => a.id === Number(b.dataset.del)))));
  if (location.hash.includes('?new')) { history.replaceState(null, '', '#/assets'); publishDialog(); }
}

async function publishDialog() {
  const src = await api('/api/sources');
  const d = modal(`<h2>發布新資料</h2><p class="muted">填好說明與使用條件後按「發布到目錄」。資料本身不會上傳到資料空間。</p>
    <form id="nf" class="stack">
      <div class="field"><label for="ti">資料名稱</label><input id="ti" maxlength="60" required placeholder="例如：轄區即時交通事件"></div>
      <div class="field"><label for="su">簡要說明</label><textarea id="su" maxlength="300" placeholder="請用 1–3 句說明：資料內容、涵蓋範圍、適合的用途（建議 50–150 字）"></textarea></div>
      <div class="field"><label>資料來源（連接器從哪裡讀取）</label>
        <div class="choices">${src.map((s, i) => `<label class="choice ${i === 0 ? 'on' : ''}"><input type="radio" name="src" value="${s.id}" ${i === 0 ? 'checked' : ''}><span>${esc(s.name)}<small>${s.id === 'upload' ? '從電腦選一個 JSON 檔' : s.live ? '即時來源' : '示範資料'}</small></span></label>`).join('')}</div></div>
      <div class="field" id="upf" hidden><label for="up">選擇 JSON 檔（3 MB 以內）</label><input id="up" type="file" accept=".json,application/json"></div>
      <div class="row" style="gap:16px;align-items:flex-start">
        <div class="field" style="flex:1"><label for="ac">使用方式</label><select id="ac"><option>僅限下載</option><option>可加值使用</option></select></div>
        <div class="field" style="width:150px"><label for="dy">授權天數</label><input id="dy" type="number" min="1" max="365" value="30"></div>
        <div class="field" style="flex:1"><label for="fq_s">更新頻率</label>${freqHtml('fq', '即時（持續更新）')}</div>
      </div>
      <label class="choice"><input type="checkbox" id="au"><span>收到申請時自動核准<small>試用時方便一個人走完流程；正式環境建議人工核准</small></span></label>
      <div class="err" id="ne"></div>
      <div class="acts"><button type="button" class="btn ghost" id="cx">取消</button><button class="btn">發布到目錄</button></div>
    </form>`);
  $('#cx', d).onclick = closeModal;
  d.querySelectorAll('input[name=src]').forEach((r) => (r.onchange = () => {
    d.querySelectorAll('.choices .choice').forEach((c) => c.classList.toggle('on', c.querySelector('input').checked));
    $('#upf', d).hidden = r.value !== 'upload' || !r.checked;
  }));
  $('#nf', d).onsubmit = async (e) => {
    e.preventDefault();
    const source = d.querySelector('input[name=src]:checked').value;
    let upload;
    if (source === 'upload') {
      const f = $('#up', d).files[0];
      if (!f) return ($('#ne').textContent = '請選擇要上傳的 JSON 檔');
      if (f.size > 3e6) return ($('#ne').textContent = '檔案超過 3 MB');
      upload = await f.text();
    }
    try {
      await api('/api/assets', { body: { title: $('#ti').value, summary: $('#su').value, source, upload, action: $('#ac').value, days: $('#dy').value, freq: $('#fq').value, auto: $('#au').checked, category: '其他' } });
      closeModal(); toast('已發布到資料目錄'); route();
    } catch (err) { $('#ne').textContent = err.message; }
  };
}

async function pRequests(page) {
  const rows = (await api('/api/contracts')).filter((c) => c.status === 'pending');
  shell(page, `${head('待審申請', '其他單位想使用貴單位的資料。看過對方的使用目的後，決定是否核准；核准後契約立即成立。')}
    <div class="list">${rows.length ? rows.map((c) => `
      <div class="item"><div class="grow"><div class="t">${esc(c.consumer)} 申請「${esc(c.title)}」</div>
        <div class="s">使用目的：${esc(c.purpose)}｜${esc(c.policy_action)}・${c.policy_days} 天｜申請時間 ${time(c.created_at)}</div>${c.note ? `<div class="info" style="margin-top:6px;white-space:pre-wrap"><b>協商意見：</b>${esc(c.note)}</div>` : ''}</div>
        <div class="acts"><button class="btn ghost sm" data-no="${c.id}">婉拒</button><button class="btn" data-ok="${c.id}">核准</button></div></div>`).join('')
      : '<div class="card empty">目前沒有待審的申請。</div>'}</div>`, { requests: rows.length });
  $('#main').querySelectorAll('[data-ok]').forEach((b) => (b.onclick = async () => { await api(`/api/contracts/${b.dataset.ok}/approve`, { body: {} }); toast('已核准，契約成立'); route(); }));
  $('#main').querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => rejectDlg(b.dataset.no)));
  timers.push(setInterval(async () => { const n = (await api('/api/contracts')).filter((c) => c.status === 'pending').length; if (n !== rows.length) route(); }, 3000));
}

async function pContracts(page) {
  const rows = (await api('/api/contracts')).filter((c) => c.status !== 'pending');
  shell(page, `${head('契約', '貴單位已核准的契約。終止契約後，對方的連接器就無法再取得資料。')}
    <div class="list">${rows.length ? rows.map((c) => `
      <div class="item"><div class="grow"><div class="t">${esc(c.no)} ${tag(c.status)}</div>
        <div class="s">${esc(c.title)}｜資料使用者 ${esc(c.consumer)}｜${c.status === 'active' ? `有效至 ${date(c.expires_at)}` : `結束於 ${date(c.ended_at || c.decided_at)}`}${c.last ? `｜最近取用 ${time(c.last.finished_at)}` : ''}</div></div>
        <div class="acts">${c.status === 'active' && c.ext_id ? '<span class="faint" style="font-size:14px">由中介層管理</span>' : ''}${c.status === 'active' && !c.ext_id ? `<button class="btn danger sm" data-end="${c.id}" data-no="${esc(c.no)}">終止契約</button>` : ''}</div></div>`).join('')
      : '<div class="card empty">還沒有契約。</div>'}</div>`, await badgesFor());
  $('#main').querySelectorAll('[data-end]').forEach((b) => (b.onclick = () => {
    const d = modal(`<h2>終止契約 ${esc(b.dataset.no)}？</h2><p>終止後，對方再按「取得資料」會被中介層拒絕。若要恢復，對方需要重新申請。</p>
      <div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn danger" id="go">終止契約</button></div>`);
    $('#cx', d).onclick = closeModal;
    $('#go', d).onclick = async () => { await api(`/api/contracts/${b.dataset.end}/terminate`, { body: {} }); closeModal(); toast('契約已終止'); route(); };
  }));
}

// ---------- 營運者（中介層） ----------
const KIND = { join: '加入', publish: '目錄', request: '申請', contract: '契約', verify: '查驗', audit: '稽核', deny: '拒絕', terminate: '終止', expire: '到期', reset: '重設', billing: '計費', open: '開放資料', credential: '憑證' };
const ledgerHtml = (rows) => `<div class="card ledger" style="padding:8px 24px">${rows.length ? rows.map((l) => `<div class="e"><span class="faint">${time(l.ts)}</span><span class="k ${l.kind}">${KIND[l.kind] || l.kind}</span><span>${esc(l.text)}</span></div>`).join('') : '<div class="empty">尚無紀錄</div>'}</div>`;
async function opHome(page) {
  const o = await api('/api/admin/overview');
  shell(page, `${head('資料空間總覽', '營運台負責身分、目錄、契約查驗與稽核。資料由參與者的連接器直接交換，營運台看不到資料內容。')}
    <div class="stats">
      <div class="stat"><b>${o.orgs.length}</b><span>參與單位</span></div>
      <div class="stat"><b>${o.stats.assets}</b><span>目錄中的資料</span></div>
      <div class="stat"><b>${o.stats.active}</b><span>生效中的契約</span></div>
      <div class="stat"><b>${o.stats.matched}<span style="font-size:18px;color:var(--faint)"> / ${o.stats.transfers}</span></b><span>稽核一致 / 完成交換</span></div>
    </div>
    <div class="row" style="justify-content:space-between;margin-bottom:12px"><h2>最新紀錄</h2><a href="#/ledger">看全部</a></div>
    ${ledgerHtml(o.ledger.slice(0, 12))}`);
  timers.push(setInterval(async () => { const n = await api('/api/admin/overview'); if (n.ledger[0]?.id !== o.ledger[0]?.id) route(); }, 3000));
}
async function opLedger(page) {
  const o = await api('/api/admin/overview');
  shell(page, `${head('交換紀錄', '資料空間裡每一個動作的紀錄：加入、發布、申請、契約、查驗、稽核。可作為事後追查的依據。', '<button class="btn ghost sm" id="rs">清除試用紀錄</button>')}${ledgerHtml(o.ledger)}`);
  $('#rs').onclick = () => {
    const d = modal(`<h2>清除所有試用紀錄？</h2><p>會刪除所有契約、傳輸紀錄與試用者上傳的資料，示範組織與帳號會保留。這個動作無法復原。</p>
      <div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn danger" id="go">清除</button></div>`);
    $('#cx', d).onclick = closeModal;
    $('#go', d).onclick = async () => { await api('/api/admin/reset', { body: {} }); closeModal(); toast('已清除試用紀錄'); route(); };
  };
}
async function opOrgs(page) {
  const o = await api('/api/admin/overview');
  shell(page, `${head('參與者', '已加入資料空間的單位與其連接器身分。')}
    <div class="scroll"><table class="tbl"><thead><tr><th>單位</th><th>類別</th><th>身分</th><th>連接器身分（DID）</th><th>發布</th><th>帳號</th></tr></thead><tbody>
    ${o.orgs.map((g) => `<tr><td><b>${esc(g.name)}</b><div class="faint" style="font-size:13px">${esc(g.intro)}</div></td><td>${esc(g.sector)}</td>
      <td>${[g.can_provide && '<span class="tag" style="background:var(--p-bg);color:var(--p-dk)">資料提供者</span>', g.can_consume && '<span class="tag" style="background:var(--c-bg);color:var(--c-dk)">資料使用者</span>'].filter(Boolean).join(' ')}</td>
      <td class="mono" style="font-size:13px;word-break:break-all">${esc(g.did)}</td><td>${g.assets}</td><td>${g.users}</td></tr>`).join('')}
    </tbody></table></div>`);
}
async function opUsers(page) {
  const rows = await api('/api/admin/users');
  shell(page, `${head('帳號管理', '可為試用者重設密碼或停用帳號。「已自行設定」代表對方已登入並改過密碼。重設後的新密碼只會顯示一次。')}
    <div class="scroll"><table class="tbl"><thead><tr><th>帳號</th><th>姓名</th><th>單位</th><th>最近登入</th><th>密碼</th><th>狀態</th><th></th></tr></thead><tbody>
    ${rows.map((u) => `<tr><td class="mono">${esc(u.username)}</td><td>${esc(u.name)}</td><td>${esc(u.org || '營運者')}</td><td>${u.last_login ? time(u.last_login) : '尚未登入'}</td><td>${u.must_change ? '<span class="tag">臨時密碼</span>' : '<span class="tag ok">已自行設定</span>'}</td>
      <td>${u.active ? '<span class="tag ok">啟用</span>' : '<span class="tag">停用</span>'}</td>
      <td style="white-space:nowrap"><button class="btn ghost sm" data-reset="${u.id}" data-u="${esc(u.username)}">重設密碼</button>${u.username !== me.username ? ` <button class="btn ghost sm" data-tog="${u.id}">${u.active ? '停用' : '啟用'}</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>`);
  $('#main').querySelectorAll('[data-reset]').forEach((b) => (b.onclick = async () => {
    const r = await api(`/api/admin/users/${b.dataset.reset}/reset`, { body: {} });
    const d = modal(`<h2>${esc(b.dataset.u)} 的新密碼</h2><p class="mono" style="font-size:24px;background:var(--bg);padding:14px 18px;border-radius:12px">${esc(r.password)}</p><p class="muted">這組密碼只會顯示這一次，請直接交給試用者。</p><div class="acts"><button class="btn" id="cx">完成</button></div>`);
    $('#cx', d).onclick = closeModal;
  }));
  $('#main').querySelectorAll('[data-tog]').forEach((b) => (b.onclick = async () => { await api(`/api/admin/users/${b.dataset.tog}/toggle`, { body: {} }); route(); }));
}


// ---------- 名詞說明（滑鼠移過去／鍵盤聚焦時顯示；用詞對齊 12/18 司長簡報） ----------
const GLOSS = {
  '總覽': '連接器的首頁：使用指引、各功能目前的數量，以及最近的資料傳輸。',
  '我的資料': '本組織要分享的資料（拖進來、填寫說明、設定使用條件後發布），以及依契約拿到的資料。',
  '資料發布': '把本組織要分享的資料拖進來、填寫說明和使用條件，確認後按「發布」，其他組織就查得到。',
  '目錄': '所有組織發布的資料項目，只有說明和使用條件，資料本身還在各組織手上。',
  '發布': '發布本組織要分享的資料：填寫說明和使用條件後送出，其他組織就能在目錄查到。資料不會上傳。',
  '紀錄': '每次傳輸後，確認對方收到的資料和送出的完全一樣；也列出費用與被拒絕的傳輸，可匯出成表格。',
  '資料空間目錄': '所有組織發布的資料項目，只有說明和使用條件，資料本身還在各組織手上。',
  '資料傳輸': '契約生效後拿資料的紀錄：可以拿一次，也可以持續接收即時更新的資料。',
  '成員': '本組織的個人帳號。組織管理員可以新增同事、設定每個人能提供或取得資料、停用離職人員；憑證發給組織，不發給個人。',
  '組織管理員': '由組織指定的負責人，可以管理本組織所有成員帳號，類似公司帳號的主帳號。',
  '稽核紀錄': '每次傳輸後，確認對方收到的資料和送出的完全一樣；被拒絕的傳輸也會記在這裡，可以匯出成表格。',
  '資料空間': '讓不同組織在「資料留在自己手上」的前提下，照雙方談好的條件分享資料的機制。',
  '連接器': '每個組織各自使用的資料分享軟體，負責談契約、證明身分、送出或接收資料。資料直接在兩個組織的連接器之間傳送。',
  '中介層': '資料空間的公共服務：管理會員、發身分證明、提供資料項目、記錄每次分享。資料本身不會經過這裡，也不會存在這裡。',
  '資料提供者': '擁有資料、決定別人能怎麼用的組織。',
  '資料使用者': '依契約取得資料、照約定方式使用的組織。',
  '參與者': '加入資料空間的組織。多數組織既提供資料也取用資料，所以同一個連接器兩種功能都有。',
  '資料目錄': '所有組織發布的資料項目：有哪些資料、使用條件是什麼。只有說明，沒有資料本身。',
  '詮釋資料': '描述資料的說明，例如名稱、內容、格式、多久更新一次。',
  '資料集': '一份對外分享的資料，契約就簽在這一份上。',
  '契約': '先談好契約，才能拿資料。對方申請、本組織同意後成立；每次傳輸前都會再確認契約還有效。',
  '契約條件': '提供者對這份資料開出的條件：對方要有哪些身分證明、可以用多久、可以怎麼用。對方同意後才能申請。',
  '授權': '拿資料前的步驟：找到資料、同意使用條件、出示身分證明後提出申請，提供者同意後契約成立。',
  '傳輸': '契約成立後拿資料：先確認契約仍有效，取得一張限時通行證，再由對方的連接器直接把資料送過來。',
  '稽核': '傳輸完後，雙方各自替資料算出一組「指紋」交給中介層比對。一樣就代表資料完整無誤，不一樣就通知雙方查明。',
  '憑證': '組織的數位身分證明，例如「是交通資料空間的會員」。由資料空間管理機構審核後發給，申請資料時出示給對方查驗。',
  'MembershipCredential': '會員證明：本組織已通過審查、簽署加入協議並同意規則手冊，是交通資料空間的會員。憑證上記錄所屬資料空間與規則手冊版本，每次和其他組織談契約都會出示。',
  '信任錨': '決定「誰發的身分證明可以相信」的單位，也就是資料空間管理機構（像社區的管委會）：訂定規則手冊、委任中介層營運者；實際審核和發證由營運者負責。',
  '資料空間管理機構': '訂定資料空間規則手冊、審核入會並簽發會員憑證的單位；日常營運委任中介層執行。',
  '中介層營運者': '實際營運資料空間公共服務的單位：審核加入、發身分證明、保存分享紀錄，依資料空間管理機構訂的規則手冊運作。',
  '授權效期': '契約可以用多久。到期或被終止後，就拿不到資料了。',
  '使用規範': '提供者訂的使用規則，例如只能用在什麼用途、要保留多久、能不能轉給別人、能不能拿去訓練人工智慧。申請就代表同意遵守。',
  'DSP': '資料空間協定：連接器之間談契約、交換資料時共同遵守的國際標準規則，讓不同廠商的連接器也能互通。',
  'EDR': '限時通行證：契約談妥後，提供者發給使用者的一次性存取資格，只能用在這份契約，時間到就失效。',
  '資料授權紀錄': '用資料算出的一組固定長度代碼。資料只要改一個字，指紋就完全不同，用來確認收到的資料沒被改過。',
  '比對一致': '雙方的資料授權紀錄相同，代表收到的資料和送出的一模一樣，這次傳輸完成。',
  '點對點': '資料從提供者直接送到使用者，中間不經過任何第三方。',
  'DID': '組織在資料空間裡的專屬身分編號，像是數位世界的統一編號。',
  '請求中心': '每一筆申請和傳輸目前進行到哪一步。',
  '資料交換': '提供者在這裡發布資料、查看誰用了；使用者在這裡取得資料。',
  '資料管理': '存在本組織連接器裡的資料：自家要分享的，和依契約收到的。',
  '本機資料夾': '收到的資料存放在本組織自己的連接器裡，不會存在中介層。',
  '取用狀況': '誰、什麼時候、依哪份契約拿了這份資料，以及有沒有完整收到。',
  '自動核准': '收到申請時自動同意，方便一個人試完整個流程；正式使用建議人工審核。',
  'job': '這次傳輸的工作編號，可以用來查詢紀錄。'
};
const g = (k, label) => `<span class="gl" tabindex="0" data-gl="${esc(k)}">${label ?? esc(k)}</span>`;
(function glossTip() {
  const tip = document.createElement('div'); tip.className = 'gltip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true;
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(tip));
  if (document.body) document.body.appendChild(tip);
  const show = (el) => {
    const k = el.dataset.gl, txt = GLOSS[k]; if (!txt) return;
    tip.innerHTML = `<b>${esc(k)}</b>${esc(txt)}`; tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8), y = r.bottom + 8;
    if (y + h > innerHeight - 8) y = r.top - h - 8;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  };
  const hide = () => (tip.hidden = true);
  document.addEventListener('mouseover', (e) => { const el = e.target.closest && e.target.closest('[data-gl]'); el ? show(el) : hide(); });
  document.addEventListener('focusin', (e) => { const el = e.target.closest && e.target.closest('[data-gl]'); el ? show(el) : hide(); });
  document.addEventListener('scroll', hide, true);
})();

// ======================================================================
// 第二版介面（參考 Aralia Data Planet 的 Connector App 架構）
// 上方三個主入口：資料管理／資料交換／請求中心；取得與發布都用分步精靈
// ======================================================================
const TOPNAV = [['data', '資料管理'], ['exchange', '資料交換'], ['requests', '請求中心']];
const CREDS = {
  // 依 12/16 討論與國際做法（IDSA、Gaia-X、Catena-X CX-0050 v2）：一個資料空間一張會員憑證；不另發領域憑證、不發政府機關憑證
  MembershipCredential: ['會員：交通資料空間會員資格', '資料空間管理機構', '通過入會審查：組織登記查核、簽署資料空間加入協議、同意資料空間規則手冊', '會員']
};
const ISSUER_DID = 'did:web:dataspace.tw:authority';
// 組織與憑證：誰發的、憑什麼發、怎麼用
function orgDialog() {
  localStorage.setItem('seen-creds', '1');
  const mc = (me.creds || [])[0];
  const since = ((mc && mc.issued_at) || me.org.created_at || '').slice(0, 10), until = mc && mc.expires_at ? mc.expires_at.slice(0, 10) : since ? (Number(since.slice(0, 4)) + 1) + since.slice(4) : '—';
  const d = modal(`<h2>組織與${g('憑證')}</h2>
    <div class="card" style="margin:12px 0"><dl class="kv2"><dt>組織</dt><dd><b>${esc(me.org.name)}</b> ${esc(me.org.name_en || '')}</dd><dt>${g('DID')}</dt><dd class="mono">${esc(me.org.did)}</dd><dt>身分</dt><dd>${me.role === 'participant' ? `${g('參與者')}：同一個連接器可以${g('資料提供者', '提供資料')}，也可以${g('資料使用者', '取得資料')}` : g(me.role === 'provider' ? '資料提供者' : '資料使用者')}</dd></dl></div>
    ${me.role === 'participant' && me.orgs && me.orgs.length > 1 ? `<div class="info" style="margin-bottom:14px"><b>測試用：切換代表的組織</b><div class="muted" style="font-size:14px;margin:4px 0 8px">正式環境一個帳號只屬於一個組織。測試時可以切換成其他組織，體驗另一方的操作（例如以運點科技身分取得景翊科技的真實資料）。</div><div class="row" style="gap:8px;flex-wrap:wrap">${me.orgs.map((o) => `<button class="btn ${o.id === me.org.id ? '' : 'ghost'} sm" data-sw="${o.id}" ${o.id === me.org.id ? 'disabled' : ''}>${esc(o.name)}${o.id === me.org.id ? '（目前）' : ''}</button>`).join('')}</div></div>` : ''}
    
    <h3 class="h3">本組織持有的憑證</h3>
    ${HELD.map((c) => `<div class="vc"><div class="vch"><span class="vci">${ICON.conn(26, '#0E7490')}</span><div><b>${g(c)}</b><small>${esc(CREDS[c][0])}</small></div><span class="spacer"></span><span class="tag ok">有效</span></div>
      <dl class="kv2"><dt>類型</dt><dd>${esc(CREDS[c][3])}憑證</dd><dt>簽發者</dt><dd>${g('資料空間管理機構')}</dd>
      ${mc ? `<dt>憑證編號</dt><dd class="mono">${esc(mc.no)}</dd><dt>所屬資料空間</dt><dd>交通資料空間</dd><dt>規則手冊</dt><dd>v${esc(mc.rulebook || '1.0')}</dd>` : ''}<dt>簽發日／有效至</dt><dd>${esc(since)} ～ ${esc(until)}</dd></dl></div>`).join('')}
    <div class="acts"><button class="btn" id="cx">知道了</button></div>`);
  $('#cx', d).onclick = () => { closeModal(); route(); };
  d.querySelectorAll('[data-sw]').forEach((b) => (b.onclick = async () => { await api('/api/switch-org', { body: { org_id: Number(b.dataset.sw) } }); me = await api('/api/me'); setHeld(); closeModal(); toast(`已切換為「${me.org.name}」`); location.hash = '#/home'; route(); }));
}

// ---------- 使用指引：照著做就學會 ----------
const seen = (k) => localStorage.getItem('seen-' + k) === '1';
function guideCard(role, st) {
  const key = 'guide-off-' + role;
  const steps = role === 'provider' ? [
    ['認識你的組織與憑證', '看看本組織的 DID 與會員憑證：誰發的、憑什麼發。', seen('creds'), 'creds'],
    ['把資料檔拖進連接器', '在下方虛線框選擇本地檔案，瀏覽器會讀出欄位與筆數（檔案不上傳）。', st.local, 'drop'],
    ['確認後發布到資料目錄', '打開剛加入的資料集，按「發布到資料目錄」。只會送出詮釋資料。', st.pub, 'pub'],
    ['審核使用者的申請', '有人申請時，到「請求中心」核准或婉拒；核准後契約成立。', st.approved, '#/requests'],
    ['查看取用狀況與稽核', '對方取用後，在「取用狀況」看到時間、筆數與比對一致 ✔。', seen('usage'), '#/exchange?tab=usage']
  ] : [
    ['認識你的組織與憑證', '看看本組織的 DID 與會員憑證：誰發的、憑什麼發。', seen('creds'), 'creds'],
    ['從資料空間取得資料', '按「從資料空間取得」，查資料目錄、接受契約條件後送出。', st.asked, 'imp'],
    ['在請求中心看進度', '協商與傳輸是非同步的，進度會一步步更新（約 30 秒）。', seen('requests'), '#/requests'],
    ['預覽與下載收到的資料', '到「資料管理」看表格預覽，或下載原始檔。', seen('data'), '#/data'],
    ['確認比對一致', '中介層比對雙方的資料授權紀錄，一致就會顯示「比對一致 ✔」。', st.matched, '#/exchange?tab=files']
  ];
  const n = steps.filter((x) => x[2]).length, next = steps.findIndex((x) => !x[2]);
  if (localStorage.getItem(key) === '1') return `<button class="guide-mini" id="gopen">${ICON.conn(18, 'currentColor')}使用指引 ${n}/${steps.length}</button>`;
  return `<section class="guide" aria-label="使用指引"><div class="gh"><div><b>${n === steps.length ? '全部完成！你已經會用連接器了' : `使用指引：照著 ${steps.length} 個步驟做，就會使用${g('連接器')}`}</b><div class="gbar"><i style="width:${n / steps.length * 100}%"></i></div></div><span class="spacer"></span><span class="muted">${n}/${steps.length}</span><button class="iconbtn gfold" id="gclose" aria-label="收合使用指引" title="收合">${CHEV(true)}</button></div>
    <ol class="gsteps">${steps.map(([t, dsc, done, act], i) => `<li class="${done ? 'done' : i === next ? 'now' : ''}"><span class="gn">${done ? '✓' : i + 1}</span><div><b>${t}</b><small>${dsc}</small>${i === next ? `<button class="btn sm" data-gact="${act}">${act === 'drop' ? '看拖放區 ↓' : '開始這一步 →'}</button>` : ''}</div></li>`).join('')}</ol></section>`;
}
function bindGuide(role) {
  const key = 'guide-off-' + role;
  const c = $('#gclose'); if (c) c.onclick = () => { localStorage.setItem(key, '1'); route(); };
  const o = $('#gopen'); if (o) o.onclick = () => { localStorage.removeItem(key); route(); };
  $('#main').querySelectorAll('[data-gact]').forEach((b) => (b.onclick = () => {
    const a = b.dataset.gact;
    if (a === 'creds') orgDialog();
    else if (a === 'drop') { const z = $('#dropz'); if (z) { z.scrollIntoView({ behavior: 'smooth', block: 'center' }); z.classList.add('over'); setTimeout(() => z.classList.remove('over'), 1600); z.focus(); } }
    else if (a === 'pub') { const t = $('#main tr[data-go*="dataset"]'); if (t) location.hash = t.dataset.go; }
    else if (a === 'imp') { const i = $('#imp'); if (i) i.click(); }
    else location.hash = a;
  }));
}
let HELD = ['MembershipCredential'];
const setHeld = () => { const v = (me && me.creds || []).filter((c) => c.valid).map((c) => c.type); HELD = v.length ? [...new Set(v)] : ['MembershipCredential']; };
const J = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
// 12/16 會前會：婉拒要寫理由，讓申請方知道哪裡不行、可以怎麼調整
const RJ = { TERMS: ['條件需要調整', '可以接受部分條件，請對方調整後重新申請'], PURPOSE: ['用途不符合規範', '申請的用途不在允許範圍內'], CREDENTIAL: ['資格或憑證不符', '申請方的資格不符合這份資料的要求'], UNAVAILABLE: ['暫不開放', '資料目前不對外提供或量能不足'], OTHER: ['其他', '其他原因'] };
function rejectDlg(id) {
  let code = 'TERMS';
  const m = modal(`<h2>婉拒這筆申請</h2><p class="muted">原因分類與理由都會通知申請方。如果只是部分條件談不攏，請選「條件需要調整」並寫下可以接受的條件，對方可以直接調整後重新申請。</p>
    <div class="field"><label>原因分類 * <small class="pcode mono">dspace:code</small></label><div class="rjc">${Object.entries(RJ).map(([k, [t, d]]) => `<label class="cred ${k === code ? 'on' : ''}"><input type="radio" name="rjc" value="${k}" ${k === code ? 'checked' : ''}><b>${t}</b><small>${d}</small></label>`).join('')}</div></div>
    <div class="field"><label for="rjr">婉拒理由 * <small class="pcode mono">dspace:reason</small></label><textarea id="rjr" maxlength="200" placeholder="例如：AI 模型訓練目前不開放；若只用於導航提示，歡迎重新申請"></textarea></div>
    <div class="err" id="rje"></div><div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn" id="ok">婉拒並通知對方</button></div>`);
  m.querySelectorAll('input[name="rjc"]').forEach((r) => (r.onchange = () => { code = r.value; m.querySelectorAll('.rjc .cred').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked)); }));
  $('#cx', m).onclick = closeModal;
  $('#ok', m).onclick = async () => { const r = $('#rjr', m).value.trim(); if (!r) { $('#rje', m).textContent = '請寫下婉拒理由'; return; }
    try { await api(`/api/contracts/${id}/reject`, { body: { reason: r, code } }); closeModal(); toast('已婉拒，原因與理由已通知申請方'); route(); } catch (e) { $('#rje', m).textContent = e.message; } };
}
const noteHtml = (c) => c.note ? `<dt>協商意見</dt><dd><div class="info" style="margin:0;white-space:pre-wrap">${esc(c.note)}</div></dd>` : '';
// 契約條件版本：既有契約依簽署時的版本
const verHtml = (c) => c.version ? `<dt>條件版本</dt><dd>第 ${c.version} 版</dd>` : '';
// 12/16 會前會：更新頻率改下拉選單，選不到再「自訂」
const FREQS = ['即時（持續更新）', '每 5 分鐘', '每小時', '每日', '每週', '每月', '每季', '每年', '不定期', '不更新（一次性靜態檔案）'];
const freqHtml = (id, v) => { if (v === '即時') v = FREQS[0]; const cus = !!v && !FREQS.includes(v);
  return `<select id="${id}_s" data-freq="${id}">${FREQS.map((o) => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}<option value="__c" ${cus ? 'selected' : ''}>自訂…</option></select><input id="${id}" maxlength="20" value="${esc(v || '')}" placeholder="例如：每 15 分鐘" ${cus ? '' : 'hidden'} style="margin-top:6px">`; };
document.addEventListener('change', (e) => { const sel = e.target.closest && e.target.closest('[data-freq]'); if (!sel) return;
  const inp = document.getElementById(sel.dataset.freq); if (!inp) return; const cus = sel.value === '__c';
  inp.hidden = !cus; inp.value = cus ? '' : sel.value; if (cus) inp.focus(); inp.dispatchEvent(new Event('input', { bubbles: true })); });
// 12/16 會前會：先隱藏費用，避免被看成資料交易所；之後要開放再改成 true
const SHOW_FEE = false;
const termsOf = (a) => J(a.terms, []).filter((t) => SHOW_FEE || !(t[2] === 'odrl:compensate' || t[0] === '費用'));
// 12/16 會前會：拿掉「政府機關」憑證；舊資料集若還要求它，視為只要求會員憑證
const credsOf = (a) => { const c = J(a.creds, ['MembershipCredential']).filter((k) => CREDS[k]); return c.length ? c : ['MembershipCredential']; };
const credOk = (a) => credsOf(a).every((c) => HELD.includes(c));
const fmtKB = (b) => (b == null ? '—' : b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1024).toFixed(1) + ' KB');
let reqBadge = 0;

const HEXBG = `<svg class="hexbg" viewBox="0 0 600 260" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">${[[470,40],[530,75],[530,145],[470,180],[410,145],[410,75],[590,40],[590,180],[350,110],[470,250],[290,40]].map(([x,y],i)=>`<path d="M${x} ${y-34}l29.4 17v34L${x} ${y+34}l-29.4-17v-34z" fill="${i%3===0?'rgba(255,255,255,.07)':'none'}" stroke="rgba(255,255,255,${i%2?'.10':'.16'})" stroke-width="1.2"/>`).join('')}</svg>`;
// 品牌列背景：延續登入頁的點陣波浪
function waveBand() {
  let d = '';
  for (let k = 0; k < 7; k++) for (let i = 0; i <= 120; i++) {
    const x = i * 12, t = i / 120, y = 14 + k * 8 + Math.sin(t * 7 + k * 0.45) * 12 * (0.4 + t);
    const a = (0.08 + 0.75 * t * t * (1 - k / 9)).toFixed(2);
    d += `<circle cx="${x}" cy="${y.toFixed(1)}" r="${(0.9 + t * 0.9).toFixed(2)}" fill-opacity="${a}"/>`;
  }
  return `<svg class="waveband" viewBox="0 0 1440 72" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="wb" x1="0" x2="1"><stop offset="0" stop-color="#22D3EE"/><stop offset="1" stop-color="#10B981"/></linearGradient></defs><g fill="url(#wb)">${d}</g></svg>`;
}
function shell2(page, inner) {
  const role = me.role, si = SITE_INFO[SITE.site] || {};
  document.body.className = role + ' v2';
  const isX = role === 'participant';
  const NAV = isX ? (me.orgAdmin ? [...XNAV, ['members', '成員']] : XNAV) : TOPNAV;
  const navKey = isX ? ({ exchange: 'assets', dataset: 'assets', data: 'assets', received: 'assets', requests: 'transfers' }[page] || page) : page;
  const multi = isX && me.orgs && me.orgs.length > 1;
  app.innerHTML = `
  <header class="top2">
    ${waveBand()}
    <a class="brand2" href="#/${isX ? 'home' : 'exchange'}"><span class="hexlogo">${ICON.conn(32, '#7DD3FC')}</span><span class="bt"><b>交通資料空間<i class="pbadge" title="測試版：用來體驗資料空間流程，不是定版功能">Prototype</i></b><small>DATA SPACE CONNECTOR</small></span></a>
    <span class="sep"></span>
    <button class="orgblk" id="orgb" title="查看組織與憑證"><span class="orgname">${esc(me.org.name)}</span><span class="orgdid mono">${multi ? '⇄ 按這裡查看憑證或切換組織' : esc(me.org.did || '')}</span></button>${isX ? '' : `<span class="rolechip">${g(role === 'provider' ? '資料提供者' : '資料使用者')}</span>
    <span class="online" id="online"><i></i>已連上中介層</span>`}
    <span class="spacer"></span>
    <nav class="tnav" aria-label="主選單">${NAV.map(([k, t]) => `<a href="#/${k}" data-gl="${t}" class="${navKey === k ? 'on' : ''}">${t}${(k === 'requests' || k === 'contracts') && reqBadge ? `<span class="badge">${reqBadge}</span>` : ''}</a>`).join('')}</nav>
    <button class="avatar" id="acct" title="${esc(me.name)}（${esc(me.username)}）">${esc(me.username.slice(0, 2).toUpperCase())}</button>
    <button class="iconbtn" id="logout" aria-label="登出" title="登出">${ICON.out}</button>
  </header>
  <main class="main2" id="main">${inner}</main>`;
  $('#logout').onclick = async () => { await api('/api/logout', { body: {} }).catch(() => {}); me = null; location.hash = ''; renderLogin(); };
  $('#acct').onclick = accountDialog;
  $('#orgb').onclick = orgDialog;
  void si;
  checkOnline();
  if (isX) setTimeout(() => tourHook(navKey), 350);
}
const tabsHtml = (tabs, on) => `<div class="tabs2" role="tablist">${tabs.map(([k, t, n]) => `<button role="tab" data-tab="${k}" class="${k === on ? 'on' : ''}">${t}${n != null ? `<small>${n}</small>` : ''}</button>`).join('')}</div>`;
const bindTabs = (fn) => $('#main').querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => fn(b.dataset.tab)));
const qp = (k) => new URLSearchParams(location.hash.split('?')[1] || '').get(k);

// 欄位型別（仿 Aralia 的 Char／Measure／Nominal）
function colType(rows, k) {
  const vs = rows.map((r) => r[k]).filter((v) => v != null && v !== '');
  if (!vs.length) return 'Char';
  if (vs.every((v) => typeof v === 'number')) return 'Measure';
  if (vs.every((v) => Array.isArray(v))) return 'Geo';
  if (vs.every((v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v))) return 'Time';
  const uniq = new Set(vs.map(String)).size;
  return uniq <= Math.max(6, vs.length / 4) ? 'Nominal' : 'Char';
}
function dataTable(rows, max = 50) {
  if (!rows.length) return '<div class="empty">沒有資料</div>';
  const all = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const keys = [...PREF.filter((k) => all.includes(k)), ...all.filter((k) => !PREF.includes(k))];
  const cell = (v) => v == null || v === '' ? '<span class="null">(null)</span>' : esc(Array.isArray(v) ? v.map((x) => typeof x === 'number' ? Number(x.toFixed(5)) : x).join(', ') : typeof v === 'object' ? JSON.stringify(v) : v);
  return `<div class="dgrid"><table><thead><tr><th class="rn"></th>${keys.map((k) => `<th><div>${esc(LABEL[k] || k)}</div><small>${colType(rows, k)}${LABEL[k] ? ' · ' + esc(k) : ''}</small></th>`).join('')}</tr></thead>
    <tbody>${rows.slice(0, max).map((r, i) => `<tr><td class="rn">${i + 1}</td>${keys.map((k) => `<td>${cell(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function wiz(title, sub, steps, step) {
  return `<div class="wz"><div class="wzh"><h2>${title}</h2><div class="muted">${sub}</div>
    <ol class="wzsteps">${steps.map((s, i) => `<li class="${i < step ? 'done' : i === step ? 'on' : ''}"><span>${i < step ? '✓' : i + 1}</span>${s}</li>`).join('<li class="arr">›</li>')}</ol></div>
    <div class="wzb" id="wzb"></div>
    <div class="wzf"><button class="btn ghost sm" id="wzc">關閉</button><span class="muted" id="wzs"></span><span class="spacer"></span><button class="btn ghost" id="wzback">上一步</button><button class="btn" id="wznext">下一步</button></div></div>`;
}

// ---------------- 資料使用者 ----------------
async function cExchange(page) {
  const tab = qp('tab') || 'datasets';
  const [ds, tx, cs] = await Promise.all([api('/api/datasets'), api('/api/transfers'), api('/api/contracts')]);
  const gst = { asked: tx.length > 0 || cs.some((c) => !c.ext_id), matched: tx.some((t) => t.audit === 'MATCHED') };
  const running = tx.filter((t) => t.status === 'running');
  const files = tx.filter((t) => t.status === 'done');
  reqBadge = running.length;
  shell2('exchange', `
    <div class="ph"><h1>資料交換</h1></div>
    ${guideCard('consumer', gst)}
    ${tabsHtml([['datasets', '取得的資料集', ds.length], ['files', '檔案', files.length]], tab)}
    ${running.length ? `<div class="banner"><span class="tag warn">交換中</span><b>${running.length} 筆取得進行中</b><span class="muted">連接器正在與資料提供者協商與傳輸，完成後會出現在下方清單</span><a class="btn ghost sm" href="#/requests">在「請求中心」查看進度 ›</a></div>` : ''}
    <div class="bar"><span class="spacer"></span><span class="muted">共 ${tab === 'files' ? files.length : ds.length} 筆</span><button class="btn" id="imp">↓ 從資料空間取得</button></div>
    ${tab === 'files' ? (files.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr><th>檔案</th><th>資料集</th><th>來源</th><th>筆數</th><th>大小</th><th>取得時間</th><th>${g('稽核')}</th><th></th></tr></thead><tbody>
      ${files.map((t) => `<tr><td class="mono">${esc(t.file || '—')}</td><td>${esc(t.title)}</td><td>${esc(t.provider)}</td><td>${t.records ?? '—'}</td><td>${fmtKB(t.bytes)}</td><td>${time(t.finished_at)}</td><td>${auditTag(t)}</td>
        <td class="nowrap"><button class="btn ghost sm" data-preview="${t.id}">預覽</button> <a class="btn ghost sm" href="${BASE}/api/transfers/${t.id}/download">下載</a></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty">還沒有取得任何檔案。按「從資料空間取得」開始。</div>')
    : (ds.length ? `<div class="tblwrap"><table class="tbl2 click"><thead><tr><th>名稱</th><th>來源</th><th>${g('契約')}</th><th>檔案</th><th>取得日</th></tr></thead><tbody>
      ${ds.map((d) => `<tr data-go="#/data?c=${d.cid}"><td><b>${esc(d.title)}</b><div class="sub">${esc(d.summary || '')}</div></td><td>${esc(d.provider)}</td><td class="mono">${esc(d.no)} ${tag(d.status)}</td><td>${d.files}</td><td>${date(d.last)}</td></tr>`).join('')}</tbody></table></div>
      <p class="foot">依契約從${g('資料空間')}取得、存入${g('本機資料夾')}的資料。點一列可預覽。</p>`
      : '<div class="card empty">還沒有取得的資料集。按「從資料空間取得」，挑選目錄中的資料並出示憑證協商。</div>')}`);
  bindTabs((k) => (location.hash = '#/exchange?tab=' + k));
  bindGuide('consumer');
  $('#imp').onclick = () => importWizard();
  $('#main').querySelectorAll('[data-go]').forEach((r) => (r.onclick = () => (location.hash = r.dataset.go)));
  $('#main').querySelectorAll('[data-preview]').forEach((b) => (b.onclick = () => preview(b.dataset.preview)));
  if (running.length) timers.push(setInterval(async () => { const n = (await api('/api/transfers')).filter((t) => t.status === 'running').length; if (n !== running.length) route(); }, 2000));
}

async function importWizard(preId) {
  const cat = (await api('/api/catalog')).filter((a) => !a.own && !a.open);
  const provs = [...new Map(cat.map((a) => [a.org_id, { id: a.org_id, name: a.provider, en: a.provider_en, did: a.provider_did, n: cat.filter((x) => x.org_id === a.org_id).length }])).values()];
  const pre = cat.find((a) => a.id === preId);
  const st = { step: pre ? 1 : 0, prov: pre ? pre.org_id : provs[0]?.id, sel: new Set(pre ? [pre.id] : []), accept: new Set(pre ? [pre.id] : []), names: {}, notes: {} };
  if (AGR === null) AGR = await api('/api/agreement-ready').then((r) => r.ok).catch(() => false);
  const d = modal(wiz('從資料空間取得', '授權 › 傳輸 › 稽核：先查資料目錄、接受契約條件，再出示憑證由連接器協商與傳輸', ['查詢資料目錄', '接受契約條件', '規劃本機資料集'], 0), true);
  d.classList.add('xl');
  const draw = () => {
    d.innerHTML = wiz('從資料空間取得', '授權 › 傳輸 › 稽核：先查資料目錄、接受契約條件，再出示憑證由連接器協商與傳輸', ['查詢資料目錄', '接受契約條件', '規劃本機資料集'], st.step);
    const B = $('#wzb', d), S = $('#wzs', d), N = $('#wznext', d), K = $('#wzback', d);
    $('#wzc', d).onclick = closeModal;
    K.hidden = st.step === 0;
    K.onclick = () => { st.step--; draw(); };
    const chosen = cat.filter((a) => st.sel.has(a.id));
    if (st.step === 0) {
      const list = cat.filter((a) => a.org_id === st.prov).sort((x, y) => (y.contract && y.contract.status === 'active' ? 1 : 0) - (x.contract && x.contract.status === 'active' ? 1 : 0) || (y.live ? 1 : 0) - (x.live ? 1 : 0));
      B.innerHTML = `<div class="info">查詢各${g('參與者')}發布在${g('資料目錄')}上的資料集。這裡只看得到${g('詮釋資料')}，資料尚未取得；可見範圍由對方依我方${g('憑證')}決定。</div>
        <details class="held"><summary>查看本組織持有的 ${HELD.length} 張憑證</summary>${HELD.map((c) => `<div class="cred on"><b>${g(c)}</b><small>${esc(CREDS[c][0])}・簽發者 ${esc(CREDS[c][1])}</small></div>`).join('')}</details>
        <div class="explore"><div class="members">${provs.map((p) => `<button class="member ${p.id === st.prov ? 'on' : ''}" data-p="${p.id}"><span><b>${esc(p.name)}</b> <small>${esc(p.en || '')}</small><small class="mono">${esc(p.did)}</small></span><span class="n">${p.n}<small>資料集</small></span></button>`).join('') || '<div class="empty">目前沒有成員發布資料</div>'}</div>
        <div class="dslist">${list.map((a) => {
          const has = a.contract && a.contract.status === 'active', pend = a.contract && a.contract.status === 'pending';
          return `<label class="dsc ${st.sel.has(a.id) ? 'on' : ''}"><input type="checkbox" data-a="${a.id}" ${st.sel.has(a.id) ? 'checked' : ''} ${pend ? 'disabled' : ''}>
            <div class="grow"><div class="t"><b>${esc(a.title)}</b>${has ? `<span class="tag ok">已有契約 ${esc(a.contract.no)}</span>` : pend ? '<span class="tag warn">協商中</span>' : ''}${a.live ? '<span class="tag a">即時</span>' : '<span class="tag">示範資料</span>'}</div>
              <div class="sub">${esc(a.summary)}</div>
              <div class="meta">提供者：${esc(a.provider)}　格式 ${esc(a.fmt || 'JSON')}　更新 ${esc(a.freq)}　索引 ${time(a.published_at)}</div></div>
            ${credOk(a) ? `<span class="tag ok okc" data-gl="MembershipCredential">✓ 憑證符合</span>` : '<span class="tag bad">憑證不足</span>'}</label>`; }).join('') || '<div class="empty">這個成員目前沒有可見的資料集</div>'}</div></div>`;
      B.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => { st.prov = Number(b.dataset.p); draw(); }));
      B.querySelectorAll('[data-a]').forEach((c) => (c.onchange = () => { const id = Number(c.dataset.a); c.checked ? (st.sel.add(id), st.accept.add(id)) : st.sel.delete(id); draw(); }));
      S.textContent = st.sel.size ? `已選 ${st.sel.size} 筆來源` : '尚未選擇來源';
      N.disabled = !st.sel.size; N.onclick = () => { st.step = 1; draw(); };
    } else if (st.step === 1) {
      B.innerHTML = `<p class="muted">每個來源各自列出契約條件；每個來源都要接受一份才能繼續。條件由提供者自行撰寫，送出請求即代表本組織同意遵守。</p>
        ${chosen.map((a) => `<div class="offer ${st.accept.has(a.id) ? 'on' : ''}"><div class="oh"><b>${esc(a.title)}</b><span class="muted">${esc(a.provider)}</span><span class="spacer"></span>${credOk(a) ? '<span class="tag ok">✓ 條件符合</span>' : '<span class="tag bad">憑證不足</span>'}</div>
          <label class="ot"><input type="checkbox" data-acc="${a.id}" ${st.accept.has(a.id) ? 'checked' : ''}><b>標準契約條件</b><span class="muted">${credsOf(a).length} 張憑證・效期 ${a.contract && a.contract.ext ? '至 ' + date(a.contract.expires_at) : a.policy_days + ' 天'}・${termsOf(a).length} 項使用規範</span></label>
          <dl class="kv2"><dt>要求的${g('憑證')}</dt><dd>${credsOf(a).map((c) => `<span class="mono ${HELD.includes(c) ? 'okt' : 'badt'}">${HELD.includes(c) ? '✓' : '✗'} ${c}</span>`).join('<br>')}</dd>
          <dt>${g('授權效期')}</dt><dd>${a.contract && a.contract.ext ? `中介層已登錄契約 ${esc(a.contract.no)}，有效至 ${date(a.contract.expires_at)}` : `自簽署起 ${a.policy_days} 天`}</dd>
          <dt>使用方式</dt><dd>${esc(a.policy_action)}</dd>
          <dt>${g('使用規範')}</dt><dd>${termsHtml(termsOf(a)) || '—'}<div class="faint" style="font-size:13px;margin-top:6px">由提供者自行撰寫；DSP 不會強制執行，送出請求即代表本組織同意遵守。</div></dd>
          ${a.contract && a.contract.status === 'active' ? '' : `<dt>完整協議</dt><dd>${AGR ? `<a class="btn ghost sm" href="${BASE}/api/assets/${a.id}/agreement-preview" target="_blank" rel="noopener">預覽完整協議</a> <span class="faint" style="font-size:13px">含準據法、保密等固定條款，與核准後產生的協議相同</span>` : '<span class="faint">協議樣板尚未設定</span>'}</dd>
          <dt>協商意見</dt><dd><textarea data-note="${a.id}" maxlength="500" rows="2" style="width:100%;box-sizing:border-box" placeholder="選填。對條件有不同意見可以寫在這裡，例如：希望保留期限改為 90 天；資料提供者會看到並決定核准或婉拒">${esc(st.notes[a.id] || '')}</textarea></dd>`}</dl></div>`).join('')}`;
      B.querySelectorAll('[data-note]').forEach((t) => (t.oninput = () => (st.notes[t.dataset.note] = t.value)));
      B.querySelectorAll('[data-acc]').forEach((c) => (c.onchange = () => { const id = Number(c.dataset.acc); c.checked ? st.accept.add(id) : st.accept.delete(id); draw(); }));
      const ok = chosen.every((a) => st.accept.has(a.id) && credOk(a));
      S.textContent = ok ? '每個來源都已挑選契約條件' : '每個來源都要接受一份契約條件';
      N.disabled = !ok; N.onclick = () => { st.step = 2; draw(); };
    } else {
      B.innerHTML = `<p class="muted">取得的資料會存成本機資料集。一份資料集是一個單位，授權簽在資料集上，不是簽在個別檔案上。</p>
        ${chosen.map((a) => `<div class="plan"><div class="field"><label>本機資料集名稱</label><input data-nm="${a.id}" value="${esc(st.names[a.id] || a.title)}" maxlength="60"></div>
          <dl class="kv2"><dt>來源</dt><dd>${esc(a.provider)}・${esc(a.title)}</dd><dt>存放位置</dt><dd class="mono">connector/inbox/</dd>
          <dt>這次會做的事</dt><dd>${a.contract && a.contract.status === 'active' ? `出示 MembershipCredential → 依契約 ${esc(a.contract.no)} 立即交換一次${a.contract.ext ? '（真實交換，約 30 秒）' : ''}` : '出示 MembershipCredential → 向資料提供者送出契約協商；核准後即可取得'}</dd></dl></div>`).join('')}`;
      B.querySelectorAll('[data-nm]').forEach((i) => (i.oninput = () => (st.names[i.dataset.nm] = i.value)));
      S.textContent = `將建立 ${chosen.length} 個資料集`;
      N.textContent = '出示憑證並送出'; N.disabled = false;
      N.onclick = async () => {
        N.disabled = true;
        let ex = 0, neg = 0; const errs = [];
        for (const a of chosen) {
          try {
            if (a.contract && a.contract.status === 'active') { await api(`/api/contracts/${a.contract.id}/fetch`, { body: {} }); ex++; }
            else { await api('/api/contracts', { body: { asset_id: a.id, purpose: purposeOf(termsOf(a)), note: (st.notes[a.id] || '').trim() } }); neg++; }
          } catch (e) { errs.push(`${a.title}：${e.message}`); }
        }
        const m = modal(`<h2>請求已送出</h2><div class="okbox">✓ ${ex ? `${ex} 筆已開始交換` : ''}${ex && neg ? '、' : ''}${neg ? `${neg} 筆正在契約協商` : ''}${!ex && !neg ? '沒有送出任何請求' : ''}</div>
          ${errs.length ? `<div class="err">${errs.map(esc).join('<br>')}</div>` : ''}
          <p class="muted">${ex ? '交換約需 30 秒，' : ''}可到請求中心查看進度；完成後會出現在「取得的資料集」。</p>
          <div class="acts"><button class="btn ghost" id="b1">回到資料交換</button><button class="btn" id="b2">查看請求中心</button></div>`);
        const X = me.role === 'participant';
        $('#b1', m).textContent = X ? '回到資料目錄' : '回到資料交換';
        $('#b1', m).onclick = () => { closeModal(); location.hash = X ? '#/catalog' : '#/exchange'; route(); };
        $('#b2', m).textContent = X ? (ex ? '查看傳輸進度' : '查看契約') : '查看請求中心';
        $('#b2', m).onclick = () => { closeModal(); location.hash = X ? (ex ? '#/transfers' : '#/contracts') : '#/requests'; route(); };
      };
    }
  };
  draw();
}

async function cRequests() {
  const [tx, cs] = await Promise.all([api('/api/transfers'), api('/api/contracts')]);
  const items = [
    ...tx.map((t) => ({ k: 'tx', at: t.started_at, t })),
    ...cs.filter((c) => ['pending', 'rejected', 'cancelled'].includes(c.status)).map((c) => ({ k: 'ct', at: c.created_at, c }))
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const running = tx.filter((t) => t.status === 'running').length;
  reqBadge = running;
  const STEP_N = ['1/5 確認契約與交換資格', '2/5 連接器自動協商（DSP）', '3/5 取得存取權杖（EDR）', '4/5 直接傳輸資料', '5/5 回報指紋、中介層稽核'];
  shell2('requests', `<div class="ph"><h1>請求中心</h1><span class="muted">${g('DSP')} 的協商與交換是非同步的；每一筆都會走過 ${g('授權')} → ${g('傳輸')} → ${g('稽核')} 三段。</span></div>
    ${items.length ? `<div class="tblwrap"><table class="tbl2 click"><thead><tr><th>時間</th><th>類型</th><th>資料集</th><th>對象</th><th>狀態</th><th>進度／結果</th></tr></thead><tbody>
    ${items.map((it) => it.k === 'tx' ? `<tr data-tx="${it.t.id}"><td class="nowrap">${time(it.t.started_at)}</td><td>資料交換<div class="sub mono">${esc(it.t.no)}・${esc(it.t.contract_no)}</div></td><td>${esc(it.t.title)}</td><td>${esc(it.t.provider)}</td><td>${auditTag(it.t)}</td>
        <td>${it.t.status === 'running' ? `<div class="prog"><i style="width:${Math.min(100, (it.t.step - 1) * 20 + 10)}%"></i></div><small class="muted">${STEP_N[Math.min(4, it.t.step - 1)] || ''}…</small>` : it.t.status === 'done' ? `<small class="muted">${it.t.records ?? '—'} 筆・${fmtKB(it.t.bytes)}${it.t.job_id ? `・job ${esc(it.t.job_id.slice(0, 8))}` : ''}</small>` : `<small class="muted">${esc(it.t.message || '')}</small>`}</td></tr>`
      : `<tr><td class="nowrap">${time(it.c.created_at)}</td><td>契約協商<div class="sub mono">${esc(it.c.no)}</div></td><td>${esc(it.c.title)}</td><td>${esc(it.c.provider)}</td><td>${tag(it.c.status)}</td>
        <td>${it.c.status === 'pending' ? `<small class="muted">等待資料提供者核准</small> <button class="btn ghost sm" data-cancel="${it.c.id}">撤回</button>` : `<small class="muted">${esc(it.c.reason || '')}</small>`}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty">還沒有任何請求。</div>'}`);
  $('#main').querySelectorAll('[data-tx]').forEach((r) => (r.onclick = () => txDetail(r.dataset.tx)));
  $('#main').querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = async (e) => { e.stopPropagation(); await api(`/api/contracts/${b.dataset.cancel}/cancel`, { body: {} }); route(); }));
  const sig = JSON.stringify(items.map((i) => i.k === 'tx' ? [i.t.id, i.t.status, i.t.step] : [i.c.id, i.c.status]));
  timers.push(setInterval(async () => {
    if (!$('#modal').hidden) return;
    const [a, b] = await Promise.all([api('/api/transfers'), api('/api/contracts')]);
    const it2 = [...a.map((t) => ({ k: 'tx', at: t.started_at, t })), ...b.filter((c) => ['pending', 'rejected', 'cancelled'].includes(c.status)).map((c) => ({ k: 'ct', at: c.created_at, c }))].sort((x, y) => String(y.at).localeCompare(String(x.at)));
    if (JSON.stringify(it2.map((i) => i.k === 'tx' ? [i.t.id, i.t.status, i.t.step] : [i.c.id, i.c.status])) !== sig) route();
  }, 1500));
}
async function txDetail(id) {
  const t0 = await api('/api/transfers/' + id);
  const d = modal(`<h2>資料交換 ${esc(t0.no)}</h2><p class="muted">${esc(t0.contract_no)}｜${esc(t0.title)}｜${esc(t0.provider)}</p><div id="fx"></div><div class="acts"><button class="btn ghost" id="cx">關閉</button></div>`);
  $('#cx', d).onclick = () => { clearTimers(); closeModal(); route(); };
  const tick = async () => {
    const t = await api('/api/transfers/' + id);
    $('#fx').innerHTML = stepsHtml(t) + resultHtml(t);
    const pv = $('#fx [data-preview]'); if (pv) pv.onclick = () => preview(pv.dataset.preview);
    if (t.status !== 'running') clearTimers();
  };
  clearTimers(); await tick(); timers.push(setInterval(tick, 700));
}

async function cData() {
  const ds = await api('/api/datasets');
  const cid = Number(qp('c')) || ds[0]?.cid;
  const cur = ds.find((x) => x.cid === cid);
  const sub = qp('t') || 'preview';
  let right = '<div class="card empty">還沒有資料集。到「資料交換」按「從資料空間取得」。</div>';
  if (cur) {
    if (sub === 'preview') {
      const p = await api(`/api/transfers/${cur.last_tid}/preview`);
      right = `<div class="dhead"><span class="tag ds">◆資料空間</span><span class="muted">來源 ${esc(cur.provider)}・契約 ${esc(cur.no)}・檔案 <span class="mono">${esc(p.file || '')}</span></span><span class="spacer"></span><b>${p.count} 筆</b><span class="muted">・${p.rows[0] ? Object.keys(p.rows[0]).length : 0} 欄</span></div>
        ${dataTable(p.rows)}
        <p class="foot">存入後的資料存在本機連接器，預覽直接讀本機資料，不會回頭打來源。${p.count > p.rows.length ? `只顯示前 ${p.rows.length} 筆；完整內容請下載檔案。` : ''}</p>`;
    } else if (sub === 'files') {
      const fs2 = await api(`/api/datasets/${cur.cid}/files`);
      right = `<div class="tblwrap"><table class="tbl2"><thead><tr><th>檔案</th><th>筆數</th><th>大小</th><th>取得時間</th><th>${g('資料授權紀錄')}（SHA-256）</th><th>${g('稽核')}</th><th></th></tr></thead><tbody>
        ${fs2.map((t) => `<tr><td class="mono">${esc(t.file)}</td><td>${t.records ?? '—'}</td><td>${fmtKB(t.bytes)}</td><td>${time(t.finished_at)}</td><td class="mono" title="${esc(t.sha_c)}">${esc((t.sha_c || '').slice(0, 16))}…</td><td>${auditTag(t)}</td><td class="nowrap"><a class="btn ghost sm" href="${BASE}/api/transfers/${t.id}/download">下載</a></td></tr>`).join('')}</tbody></table></div>`;
    } else {
      right = `<div class="card"><dl class="kv2"><dt>${g('契約')}</dt><dd class="mono">${esc(cur.no)} ${tag(cur.status)}</dd><dt>提供者</dt><dd>${esc(cur.provider)}<div class="mono faint" style="font-size:13px">${esc(cur.provider_did)}</div></dd>
        <dt>有效至</dt><dd>${date(cur.expires_at)}${cur.ext_id ? '（由中介層登錄管理）' : ''}</dd><dt>出示的${g('憑證')}</dt><dd>${credsOf(cur).map((c) => `<span class="mono okt">✓ ${c}</span>`).join('<br>')}</dd>
        <dt>${g('使用規範')}</dt><dd>${termsHtml(termsOf(cur)) || '—'}</dd></dl></div>`;
    }
  }
  shell2('data', `<div class="ph"><h1>資料管理</h1></div>
    <div class="dm"><aside class="dsl"><div class="grp">從資料空間取得 <small>${ds.length} Datasets</small></div>
      ${ds.map((x) => `<a class="dsi ${x.cid === cid ? 'on' : ''}" href="#/data?c=${x.cid}"><span class="dot ds"></span>${esc(x.title)}<small>${x.files}</small></a>`).join('') || '<div class="faint" style="padding:8px 12px">尚無資料集</div>'}
      <p class="legend">紫色圖示代表資料來自資料空間；資料存在本機連接器。</p></aside>
    <section class="dmain">${cur ? `<div class="dtitle"><h2>${esc(cur.title)}</h2>${tabsHtml([['preview', '資料預覽'], ['files', '檔案', cur.files], ['contract', '契約與來源']], sub)}</div>` : ''}${right}</section></div>`);
  bindTabs((k) => (location.hash = `#/data?c=${cid}&t=${k}`));
}


// ---------------- 提供者：拖放加入本機 → 人工確認發布 ----------------
const pubTag = (a) => a.status === 'published' ? '<span class="tag ok okc">已發布</span>' : a.status === 'hidden' ? '<span class="tag">已撤下</span>' : '<span class="tag local">草稿・未發布</span>';
const MAXF = 3e6;
const feeText = (a) => { const t = J(a.terms, []).find((x) => x[2] === 'odrl:compensate' || x[0] === '費用'); return t ? t[1] : '免費'; };
const fmtTime = (t) => { try { return new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }); } catch { return t; } };
// 資料位置：目錄只記錄「在哪裡」，資料本身留在提供者端
const locOf = (a) => a.open ? 'TDX 運輸資料流通服務平臺（開放資料 API）' : a.source === 'tcc' ? `${esc(a.provider || '景翊科技（TomTom 代理）')}連接器（提供者端）・即時 API` : a.source === 'http' ? `${esc(a.provider || me?.org?.name || '提供者')}連接器（提供者端）・即時 API${a.own && a.api_url ? `・<span class="mono">${esc(a.api_url.replace(/\?.*/, ''))}</span>` : ''}` : `${esc(a.provider || me?.org?.name || '提供者')}連接器（提供者端）${a.file_name ? `・<span class="mono">${esc(a.file_name)}</span>` : ''}`;
const UPICON = `<svg width="64" height="52" viewBox="0 0 64 52" fill="none" aria-hidden="true"><path d="M17 44h-2.5C7.6 44 2 38.4 2 31.5 2 25.3 6.6 20.1 12.6 19.2 14.6 10.5 22.4 4 31.7 4c8.1 0 15.1 5 17.9 12.2C57.2 16.9 62 22.9 62 30.2 62 37.8 55.8 44 48.2 44H47" fill="currentColor" opacity=".18"/><path d="M17 44h-2.5C7.6 44 2 38.4 2 31.5 2 25.3 6.6 20.1 12.6 19.2 14.6 10.5 22.4 4 31.7 4c8.1 0 15.1 5 17.9 12.2C57.2 16.9 62 22.9 62 30.2 62 37.8 55.8 44 48.2 44H47" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M32 48V24M23 32l9-9 9 9" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function dropzoneHtml(compact) {
  return `<label class="dropz ${compact ? 'compact' : ''}" id="dropz" tabindex="0">
    <input type="file" id="dropf" accept=".json,.csv,.pdf,.docx,application/json,text/csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden>
    <span class="dz-ic">${UPICON}</span>
    <span class="dz-t"><b>選擇本地檔案，產生資料說明</b><small>資料檔（JSON、CSV）或文件（PDF、Word .docx），3 MB 以內。原檔只存在本單位連接器，<b>不會送到中介層</b>；目錄只記錄資料說明與資料位置，資料留在提供者端。</small><span class="btn sm dz-btn">選擇檔案</span></span>
  </label>`;
}
let dropHandler = (f) => (/\.(pdf|docx)$/i.test(f.name) ? ingestDoc(f) : ingestFile(f));
function bindDrop(onFile) { dropHandler = onFile; }
(function dropWiring() {
  const take = (file) => { if (!file || !dropHandler) return; if (file.size > MAXF) return toast('檔案超過 3 MB'); if (/\.doc$/i.test(file.name)) return toast('舊版 Word（.doc）不支援，請另存成 .docx'); if (!/\.(json|csv|pdf|docx)$/i.test(file.name)) return toast('支援 JSON、CSV、PDF、Word（.docx）'); if (/\.(pdf|docx)$/i.test(file.name)) return ingestDoc(file); dropHandler(file); };
  const zone = (e) => e.target.closest && e.target.closest('#dropz');
  ['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { const z = zone(e); if (z) { e.preventDefault(); z.classList.add('over'); } }));
  document.addEventListener('dragleave', (e) => { const z = zone(e); if (z) z.classList.remove('over'); });
  document.addEventListener('drop', (e) => { const z = zone(e); if (z) { e.preventDefault(); z.classList.remove('over'); take(e.dataTransfer.files[0]); } });
  document.addEventListener('change', (e) => { if (e.target.id === 'dropf') { take(e.target.files[0]); e.target.value = ''; } });
  document.addEventListener('keydown', (e) => { const z = zone(e); if (z && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $('#dropf').click(); } });
})();
function parseCsvText(txt) {
  const out = []; let row = [], cur = '', q = false;
  txt = txt.replace(/^﻿/, '');
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x !== '')) out.push(row); row = []; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); if (row.some((x) => x !== '')) out.push(row); }
  if (out.length < 2) return [];
  const head = out[0].map((h, i) => h.trim() || `欄位${i + 1}`);
  return out.slice(1).map((r) => Object.fromEntries(head.map((h, i) => { const v = r[i] ?? ''; return [h, v !== '' && !isNaN(Number(v)) && /^-?\d/.test(v) ? Number(v) : v]; })));
}
async function readDataFile(file) {
  const text = await file.text();
  const fmt = /\.csv$/i.test(file.name) ? 'csv' : 'json';
  let rows;
  if (fmt === 'csv') rows = parseCsvText(text);
  else { const j = JSON.parse(text); rows = Array.isArray(j) ? j : (Object.values(j).find(Array.isArray) || [j]); }
  return { text, fmt, rows: rows.filter((r) => r && typeof r === 'object') };
}
const schemaHtml = (cols) => `<div class="schema">${cols.map((c) => `<span class="col"><b>${esc(LABEL[c.name] || c.name)}</b><small>${c.type}${LABEL[c.name] ? ' · ' + esc(c.name) : ''}</small></span>`).join('')}</div>`;
// 拖放時在瀏覽器解析出的詮釋資料（CSV 欄位／文件格式、頁數、字數、關鍵字），發布後在目錄與資料頁都看得到
const fmtOf = (a) => { const m = /\.(\w+)$/.exec(a.file_name || ''); return m ? m[1].toUpperCase() : ''; };
function assetMetaHtml(a, compact) {
  const doc = J(a.doc, null), cols = J(a.schema, []);
  if (!doc && !cols.length) return '';
  const kv = [];
  if (doc) {
    kv.push(['格式', esc(doc.format || fmtOf(a))]);
    if (a.file_bytes) kv.push(['大小', fmtKB(a.file_bytes)]);
    if (doc.pages) kv.push(['頁數', doc.pages + ' 頁']);
    if (doc.words) kv.push(['字數', '約 ' + Number(doc.words).toLocaleString() + ' 字']);
    if (doc.language) kv.push(['語言', esc(doc.language)]);
    if (doc.author) kv.push(['作者', esc(doc.author)]);
    if (doc.created) kv.push(['建立日期', esc(doc.created)]);
  } else {
    if (fmtOf(a)) kv.push(['格式', fmtOf(a)]);
    if (a.file_bytes) kv.push(['大小', fmtKB(a.file_bytes)]);
    if (a.rows_n) kv.push(['筆數', Number(a.rows_n).toLocaleString() + ' 筆']);
    kv.push(['欄位數', cols.length + ' 欄']);
  }
  const kws = doc && Array.isArray(doc.keywords) ? doc.keywords : [];
  const heads = doc && Array.isArray(doc.headings) ? doc.headings : [];
  return `<div class="dmeta${compact ? ' compact' : ''}"><div class="dmh">${g('詮釋資料')}<small>發布時自動解析，資料本身不會送出</small></div>
    <dl class="dmkv">${kv.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    ${kws.length ? `<div class="dmsub">關鍵字</div><div class="kwbox">${kws.map((k) => `<span class="kw ro">${esc(k)}</span>`).join('')}</div>` : ''}
    ${!compact && heads.length ? `<div class="dmsub">章節</div><ol class="docheads">${heads.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>` : ''}
    ${cols.length ? `<div class="dmsub">欄位（${cols.length}）</div>${schemaHtml(compact ? cols.slice(0, 8) : cols)}${compact && cols.length > 8 ? `<small class="muted">另有 ${cols.length - 8} 欄</small>` : ''}` : ''}</div>`;
}
const colsOf = (rows) => { const keys = [...new Set(rows.slice(0, 500).flatMap((r) => Object.keys(r)))]; return keys.map((k) => ({ name: k, type: colType(rows.slice(0, 500), k) })); };

// ---------- 使用規範（Usage Policy）引導式設定：對照 IDS 使用控制樣式、W3C ODRL 與 ODRL AI 詞彙 ----------
const TRI = ['允許', '須事先書面同意', '禁止'];
const FEE_OPTS = ['免費', '每次取得 NT$100', '每月 NT$1,000（訂閱）', '每年 NT$10,000（訂閱）', '依雙方另訂報價'];
const POL = [
  { grp: 'use', id: 'privacy', label: '個資與去識別', code: 'odrl:anonymize', enf: '契約約束', opts: ['資料不含個資', '須去識別化後使用，不得嘗試重新識別'], hint: '寫進契約的約定：系統無法檢查對方是否真的去識別化，由雙方依約遵守、事後稽核。' },
  { grp: 'use', id: 'purpose', label: '使用目的', code: 'odrl:purpose', enf: '契約約束', multi: ['導航與路況提示', '交通管理與規劃', '學術研究', '公共服務', '商業加值服務'], hint: '資料使用者只能把資料用在勾選的目的。' },
  { grp: 'use', id: 'retention', label: '保留期限', code: 'ids:DELETE_AFTER', enf: '連接器強制', opts: ['取得後 30 天內刪除', '取得後 90 天內刪除', '取得後 180 天內刪除', '契約有效期間可保留，契約結束即刪除', '不限'], hint: '對應 IDS「Use Data and Delete it After」，連接器到期自動刪除本機檔案。' },
  { grp: 'use', id: 'count', label: '取用頻率', code: 'odrl:count', enf: '連接器強制', opts: ['不限', '每日最多 1,000 次', '每日最多 100 次', '契約期間最多 10 次'], hint: '對應 IDS「Restricted Number of Usages」，超過即被中介層拒絕。' },
  { grp: 'use', id: 'distribute', label: '再散布', code: 'odrl:distribute', enf: '契約約束', opts: ['不得轉提供第三方', '可公開加值後的彙總結果，不得公開原始資料', '可轉提供，但對方須遵守相同條件'], hint: '資料使用者能不能把資料再交給別人。' },
  { grp: 'use', id: 'spatial', label: '處理地點', code: 'odrl:spatial', enf: '契約約束', opts: ['不限', '僅限臺灣境內處理與儲存'], hint: '資料可以在哪裡處理、存放。' },
  { grp: 'use', id: 'attrib', label: '標示出處', code: 'odrl:attribute', enf: '契約約束', opts: ['對外呈現時須標示資料來源', '不需標示'], hint: '' },
  { grp: 'use', id: 'log', label: '使用紀錄', code: 'ids:LOG', enf: '連接器強制', opts: ['每次傳輸紀錄回報中介層', '另須每月回報使用情形摘要'], hint: '對應 IDS「Local Logging」，交換紀錄由中介層保存供稽核。' },
  { grp: 'ai', id: 'ai-augment', label: 'AI 推論／RAG 輸入', code: 'ai:ai-augment', enf: '契約約束', opts: TRI, hint: '把資料當成 AI 的輸入或檢索來源（RAG），不改變模型本身。' },
  { grp: 'ai', id: 'ai-training', label: 'AI 模型訓練（含微調）', code: 'ai:ai-training', enf: '契約約束', opts: TRI, hint: '用資料訓練或微調模型，會改變模型參數。' },
  { grp: 'ai', id: 'ai-train-gen', label: '生成式 AI 訓練', code: 'ai:ai-train-gen', enf: '契約約束', opts: TRI, hint: '訓練能產生文字、影像等內容的模型，資料可能被模型重現。' },
  { grp: 'ai', id: 'agent', label: 'AI Agent 自動取用', code: 'odrl:assignee', enf: '連接器強制', opts: ['允許，但 Agent 須持本組織授權並標示 Agent 身分', '允許，但每次取用須經人員核可', '不允許，須由人員操作連接器'], hint: 'AI Agent（例如透過 MCP 的工具）代表組織呼叫連接器時的規則；連接器會檢查請求是否帶有 Agent 身分。' },
  { grp: 'ai', id: 'ai-output', label: 'AI 產出物', code: 'odrl:derive', enf: '契約約束', opts: ['可對外提供，但不得還原或重現原始資料', '僅限組織內部使用'], hint: 'AI 根據這份資料產生的結果可以怎麼用。' }
];
const POL_TPL = {
  open: ['開放加值', { purpose: ['導航與路況提示', '交通管理與規劃', '學術研究', '公共服務', '商業加值服務'], retention: '不限', count: '不限', distribute: '可公開加值後的彙總結果，不得公開原始資料', spatial: '不限', privacy: '資料不含個資', attrib: '對外呈現時須標示資料來源', log: '每次傳輸紀錄回報中介層', 'ai-augment': '允許', 'ai-training': '允許', 'ai-train-gen': '須事先書面同意', agent: '允許，但 Agent 須持本組織授權並標示 Agent 身分', 'ai-output': '可對外提供，但不得還原或重現原始資料' }],
  std: ['標準（建議）', { purpose: ['導航與路況提示', '交通管理與規劃'], retention: '取得後 180 天內刪除', count: '不限', distribute: '不得轉提供第三方', spatial: '不限', privacy: '資料不含個資', attrib: '對外呈現時須標示資料來源', log: '每次傳輸紀錄回報中介層', 'ai-augment': '允許', 'ai-training': '須事先書面同意', 'ai-train-gen': '禁止', agent: '允許，但 Agent 須持本組織授權並標示 Agent 身分', 'ai-output': '可對外提供，但不得還原或重現原始資料' }],
  strict: ['嚴格（限本資料空間內）', { purpose: ['交通管理與規劃'], retention: '取得後 30 天內刪除', count: '每日最多 100 次', distribute: '不得轉提供第三方', spatial: '僅限臺灣境內處理與儲存', privacy: '須去識別化後使用，不得嘗試重新識別', attrib: '對外呈現時須標示資料來源', log: '另須每月回報使用情形摘要', 'ai-augment': '須事先書面同意', 'ai-training': '禁止', 'ai-train-gen': '禁止', agent: '不允許，須由人員操作連接器', 'ai-output': '僅限組織內部使用' }]
};
const termsHtml = (ts) => { if (!ts.length) return ''; const ai = ts.filter((t) => /^ai:|assignee|derive/.test(t[2] || '')), gen = ts.filter((t) => !ai.includes(t));
  const one = ([k, v, c]) => `<div class="term"><span>${esc(k)}</span>${/禁止|不允許/.test(v) ? `<b class="badt">${esc(v)}</b>` : /允許$/.test(v) ? `<b class="okt">${esc(v)}</b>` : esc(v)}${c ? ` <small class="pcode mono">${esc(c)}</small>` : ''}</div>`;
  return gen.map(one).join('') + (ai.length ? `<div class="tsub">AI 與 AI Agent</div>${ai.map(one).join('')}` : ''); };
function polInit(terms) {
  const p = { custom: [], tpl: '' };
  const coded = (terms || []).filter((t) => t[2]);
  if (!coded.length) { Object.assign(p, JSON.parse(JSON.stringify(POL_TPL.std[1]))); p.tpl = 'std'; p.custom = (terms || []).filter((t) => !['用途限制', '保留期限', '再散布'].includes(t[0])).map((t) => [t[0], t[1]]); return p; }
  for (const t of terms) { const f = POL.find((x) => x.code === t[2] && x.label === t[0]); if (!f) { p.custom.push([t[0], t[1]]); continue; } p[f.id] = f.multi ? t[1].split('、') : t[1]; }
  return p;
}
function polTerms(p) {
  const out = POL.map((f) => f.multi ? (p[f.id] || []).length ? [f.label, p[f.id].join('、'), f.code] : null : p[f.id] && !['自訂', '__c'].includes(p[f.id]) ? [f.label, p[f.id], f.code] : null).filter(Boolean);
  return [...out, ...p.custom.filter((t) => t[0] && t[1])];
}
const purposeOf = (terms) => ((terms || []).find((t) => t[2] === 'odrl:purpose' || t[0] === '用途限制') || [, '依契約條件使用'])[1];
function polHtml(st) {
  const p = st.pol;
  const row = (f) => `<div class="prow"><div class="pl"><b>${esc(f.label)}</b><span class="pcode mono">${esc(f.code)}</span><span class="penf ${f.enf === '連接器強制' ? 'hard' : ''}" title="${f.enf === '連接器強制' ? '由連接器或中介層在技術上直接擋下' : '寫進契約，由雙方依約遵守、事後稽核'}">${f.enf}</span>${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</div>
    <div class="pv">${f.multi ? [...f.multi, ...(p[f.id] || []).filter((o) => !f.multi.includes(o))].map((o) => `<label class="pchk ${(p[f.id] || []).includes(o) ? 'on' : ''}"><input type="checkbox" data-pm="${f.id}" value="${esc(o)}" ${(p[f.id] || []).includes(o) ? 'checked' : ''}>${esc(o)}</label>`).join('') + `<span class="padd"><input data-pmadd="${f.id}" maxlength="40" placeholder="自訂其他目的，按 Enter 加入"><button type="button" class="btn ghost sm" data-pmbtn="${f.id}">加入</button></span>`
      : f.opts === TRI ? `<div class="pseg">${[...TRI, '自訂'].map((o) => { const cur = TRI.includes(p[f.id]) ? p[f.id] : '自訂'; return `<label class="${cur === o ? 'on ' + (o === '允許' ? 'y' : o === '禁止' ? 'n' : 'm') : ''}"><input type="radio" name="pr_${f.id}" data-pr="${f.id}" value="${o}" ${cur === o ? 'checked' : ''}>${o}</label>`; }).join('')}</div>${TRI.includes(p[f.id]) ? '' : `<input class="pcus" data-pc="${f.id}" maxlength="200" value="${esc(p[f.id] === '自訂' ? '' : p[f.id] || '')}" placeholder="寫下你的條件，例如：僅限用於交通安全相關模型">`}`
      : `<select data-ps="${f.id}">${f.opts.map((o) => `<option ${p[f.id] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}<option value="__c" ${f.opts.includes(p[f.id]) ? '' : 'selected'}>自訂…</option></select>${f.opts.includes(p[f.id]) ? '' : `<input class="pcus" data-pc="${f.id}" maxlength="200" value="${esc(p[f.id] === '__c' ? '' : p[f.id] || '')}" placeholder="寫下你的條件">`}`}</div></div>`;
  return `<div class="polb"><div class="polh"><div><b>${g('使用規範')}（Usage Policy）</b><div class="muted" style="font-size:13.5px">先選一個範本，再逐項調整（「開放加值」「標準」可提供給其他資料空間的參與者申請；「嚴格」只限本交通資料空間的參與者）；每一項都可以選「自訂」寫自己的條件。項目對照 IDS 使用控制樣式、W3C ODRL 與 ODRL AI 詞彙；標「連接器強制」的會由系統直接擋下，其餘寫進契約由雙方遵守。</div></div></div>
    <div class="ptpl">${Object.entries(POL_TPL).map(([k, [t]]) => `<button type="button" class="chip ${p.tpl === k ? 'on' : ''}" data-tpl="${k}">${t}</button>`).join('')}</div>
    <h4 class="pg">一般使用</h4>${POL.filter((f) => f.grp === 'use').map(row).join('')}
    <h4 class="pg">AI 與 AI Agent</h4>${POL.filter((f) => f.grp === 'ai').map(row).join('')}
    <h4 class="pg">其他條款（選填）</h4>
    ${p.custom.map(([k, v], i) => `<div class="trow"><input data-ck="${i}" value="${esc(k)}" maxlength="20" placeholder="條款名稱" aria-label="條款名稱"><input data-cv="${i}" value="${esc(v)}" maxlength="200" placeholder="條款內容" aria-label="條款內容"><button type="button" class="iconbtn" data-cdel="${i}" aria-label="刪除">✕</button></div>`).join('')}
    <button type="button" class="btn ghost sm" data-cadd="1">＋ 新增一條</button></div>`;
}
function polSync(root, st) {
  if (st._skipPol) { st._skipPol = false; return; }
  const p = st.pol;
  POL.forEach((f) => {
    if (f.multi) p[f.id] = [...root.querySelectorAll(`[data-pm="${f.id}"]:checked`)].map((i) => i.value);
    else {
      const c = root.querySelector(`[data-pc="${f.id}"]`), r = f.opts === TRI ? root.querySelector(`[data-pr="${f.id}"]:checked`) : root.querySelector(`[data-ps="${f.id}"]`);
      if (!r) return;
      const custom = r.value === '自訂' || r.value === '__c';
      p[f.id] = custom ? (c ? c.value : (f.opts.includes(p[f.id]) ? '' : p[f.id])) || (f.opts === TRI ? '自訂' : '__c') : r.value;
    }
  });
  root.querySelectorAll('[data-ck]').forEach((i) => (p.custom[i.dataset.ck][0] = i.value)); root.querySelectorAll('[data-cv]').forEach((i) => (p.custom[i.dataset.cv][1] = i.value));
}
function polBind(root, st, redraw) {
  const re = () => { polSync(root, st); st.pol.tpl = ''; redraw(); };
  root.querySelectorAll('[data-tpl]').forEach((b) => (b.onclick = () => { const c = st.pol.custom; polSync(root, st); st.pol = { ...JSON.parse(JSON.stringify(POL_TPL[b.dataset.tpl][1])), custom: c, tpl: b.dataset.tpl }; st._skipPol = true; redraw(); }));
  root.querySelectorAll('[data-pm],[data-pr],[data-ps]').forEach((i) => (i.onchange = re));
  root.querySelectorAll('[data-pc]').forEach((i) => (i.oninput = () => { st.pol[i.dataset.pc] = i.value || (POL.find((f) => f.id === i.dataset.pc).opts === TRI ? '自訂' : '__c'); st.pol.tpl = ''; }));
  const addP = (id) => { const i = root.querySelector(`[data-pmadd="${id}"]`); const v = i.value.trim(); if (!v) return; polSync(root, st); const a = st.pol[id] || []; if (!a.includes(v)) a.push(v); st.pol[id] = a; st._skipPol = true; redraw(); };
  root.querySelectorAll('[data-pmbtn]').forEach((b) => (b.onclick = () => addP(b.dataset.pmbtn)));
  root.querySelectorAll('[data-pmadd]').forEach((i) => (i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addP(i.dataset.pmadd); } }));
  root.querySelectorAll('[data-cdel]').forEach((b) => (b.onclick = () => { polSync(root, st); st.pol.custom.splice(Number(b.dataset.cdel), 1); redraw(); }));
  root.querySelectorAll('[data-cadd]').forEach((b) => (b.onclick = () => { polSync(root, st); st.pol.custom.push(['', '']); redraw(); }));
}

// 詮釋資料＋契約條件表單（拖放加入與編輯共用）
// 自動帶入的欄位：標成「待確認」，提供者修改或按「內容正確」後才算確認
const sumIssues = (t) => {
  const s = String(t || '').trim(), out = [];
  if (!s) return ['尚未填寫說明'];
  const zh = (s.match(/[一-鿿]/g) || []).length;
  if (s.length < 30) out.push(`只有 ${s.length} 字，建議 50–150 字`);
  if (s.length > 200) out.push(`有 ${s.length} 字，建議精簡到 150 字以內`);
  if (/(…|\.\.\.)$/.test(s) || (zh && !/[。！？.!?」）)]$/.test(s))) out.push('結尾像是被截斷，句子沒有寫完');
  if (/^[A-Za-z][A-Za-z0-9 ,:;'’\-]{12,}/.test(s) && zh) out.push('開頭夾著英文標題或片段，像是從文件直接擷取');
  if (/^[，、。；：）」]/.test(s) || /^(?:[一二三四五六七八九十]+、|\d+[.、])/.test(s)) out.push('開頭像是從段落中間或章節編號擷取');
  if (/(?:組|科|課|室|處)\s*[一-鿿]{2,3}\s+(?:由|依|在|於)/.test(s)) out.push('可能夾帶作者姓名或單位');
  if (!/(資料|內容|包含|涵蓋|提供|說明|統計|紀錄|研究|分析)/.test(s)) out.push('建議說明這份資料的內容與適合的用途');
  return out;
};
const titleIssues = (t) => {
  const s = String(t || '').trim(), out = [];
  if (s.length > 30) out.push(`有 ${s.length} 字，名稱建議 30 字以內`);
  if (/^[a-z]/.test(s) || /^[，、。；：）」]/.test(s)) out.push('開頭像是從句子中間擷取');
  if (/(?:組|科|課|室|處)\s*[一-鿿]{2,3}\s/.test(s)) out.push('可能夾帶作者姓名或單位');
  return out;
};
const autoTag = (st, k) => st.autoF && st.autoF.has(k) ? `<span class="aft">自動帶入・請確認<button type="button" class="afok" data-afok="${k}">內容正確</button></span>` : '';
function metaForm(root, st, onChange) {
  const draw = () => {
    root.innerHTML = `<div class="stack">
      <div class="field ${st.autoF && st.autoF.has('title') ? 'af' : ''}"><label>資料集名稱 * ${autoTag(st, 'title')}</label><input id="mf_ti" maxlength="60" value="${esc(st.title)}"><div id="mf_tq" class="sumq"></div></div>
      <div class="field ${st.autoF && st.autoF.has('summary') ? 'af' : ''}"><label>說明 ${autoTag(st, 'summary')}</label><textarea id="mf_su" maxlength="300" rows="4" placeholder="請用 1–3 句說明：資料內容、涵蓋範圍、適合的用途（建議 50–150 字）">${esc(st.summary)}</textarea><div id="mf_sq" class="sumq"></div></div>
      <div class="row2"><div class="field"><label>更新頻率</label>${freqHtml('mf_fq', st.freq)}</div><div class="field ${st.autoF && st.autoF.has('period') ? 'af' : ''}"><label>資料涵蓋期間 ${autoTag(st, 'period')}</label><input id="mf_pe" maxlength="40" value="${esc(st.period)}" placeholder="例如 2026-01 ～ 2026-12"></div></div>
      <h3 class="h3">${g('契約條件')}</h3>
      <div class="field"><label>要求對方持有的${g('憑證')}</label>${Object.entries(CREDS).map(([k, [t, i]]) => `<label class="cred ${st.creds.has(k) ? 'on' : ''}"><input type="checkbox" data-cr="${k}" ${st.creds.has(k) ? 'checked' : ''} ${k === 'MembershipCredential' ? 'disabled' : ''}><b>${k}</b><small>${esc(t)}・簽發者 ${esc(i)}</small></label>`).join('')}</div>
      <div class="field" style="max-width:320px"><label>${g('授權效期')}</label><select id="mf_dy">${[[30, '自簽署起 30 天'], [90, '自簽署起 3 個月'], [180, '自簽署起 6 個月'], [365, '自簽署起 12 個月']].map(([v, t]) => `<option value="${v}" ${st.days === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      ${polHtml(st)}
      <label class="cred ${st.auto ? 'on' : ''}"><input type="checkbox" id="mf_au" ${st.auto ? 'checked' : ''}><b>${g('自動核准', '收到申請時自動核准')}</b><small>試用時方便；正式環境建議人工核准</small></label></div>`;
    root.querySelectorAll('[data-cr]').forEach((c) => (c.onchange = () => { sync(); c.checked ? st.creds.add(c.dataset.cr) : st.creds.delete(c.dataset.cr); draw(); }));
    polBind(root, st, () => { sync(); draw(); });
    $('#mf_au', root).onchange = () => { sync(); draw(); };
    const sq = () => { const iss = sumIssues($('#mf_su', root).value); $('#mf_sq', root).innerHTML = iss.length ? `<b>說明可以再調整：</b><ul>${iss.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<span class="ok">說明看起來完整</span>'; $('#mf_sq', root).className = 'sumq ' + (iss.length ? 'warn' : 'good'); };
    sq();
    const tq = () => { const iss = titleIssues($('#mf_ti', root).value), el = $('#mf_tq', root); el.innerHTML = iss.length ? `<b>名稱可以再調整：</b><ul>${iss.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''; el.className = 'sumq ' + (iss.length ? 'warn' : ''); };
    tq();
    root.querySelectorAll('[data-afok]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); sync(); st.autoF.delete(b.dataset.afok); draw(); st.onAuto && st.onAuto(); }));
    const fk = { mf_ti: 'title', mf_su: 'summary', mf_pe: 'period' };
    root.oninput = (e) => { sync(); if (e.target.id === 'mf_su') sq(); if (e.target.id === 'mf_ti') tq(); const k = fk[e.target.id]; if (k && st.autoF && st.autoF.has(k)) { st.autoF.delete(k); const f = e.target.closest('.field'); f.classList.remove('af'); const t = f.querySelector('.aft'); if (t) t.remove(); st.onAuto && st.onAuto(); } onChange && onChange(); };
  };
  const sync = () => {
    st.title = $('#mf_ti', root).value; st.summary = $('#mf_su', root).value; st.freq = $('#mf_fq', root).value; st.period = $('#mf_pe', root).value;
    st.days = Number($('#mf_dy', root).value); st.auto = $('#mf_au', root).checked;
    polSync(root, st);
  };
  if (!st.pol) st.pol = polInit(st.terms);
  draw();
  return sync;
}
const metaBody = (st) => ({ title: st.title, summary: st.summary, freq: st.freq, period: st.period, days: st.days, auto: st.auto, creds: [...st.creds], terms: polTerms(st.pol) });

const b64Of = async (f) => { const u = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
async function ingestDoc(file) {
  toast('正在您的瀏覽器裡解析文件（原檔只存在本單位連接器，不會送到中介層）…');
  let m;
  try { const { draft } = await import('./docmeta.mjs'); m = await draft(await file.arrayBuffer(), file.name); } catch (e) { return toast(e.message || '解析失敗'); }
  const st = { title: m.title, summary: m.summary, freq: '不更新（一次性靜態檔案）', period: m.created ? `${m.created} 起` : '', days: 365, auto: false, creds: new Set(['MembershipCredential']),
    terms: [['用途限制', '依契約約定用途使用'], ['保留期限', '取得後 180 天內刪除'], ['再散布', '不得轉提供第三方']] };
  st.autoF = new Set(['title', 'summary', ...(m.created ? ['period'] : [])]);
  let kws = [...m.keywords];
  const row = (k, v, code) => v ? `<dt>${k}</dt><dd>${v}${code ? ` <small class="pcode mono">${code}</small>` : ''}</dd>` : '';
  const d = modal(`<div class="wz"><div class="wzh"><h2>已自動帶出詮釋資料草稿</h2><div class="muted">已在您的瀏覽器讀完這份文件（原檔只存在本單位連接器，不會送到中介層），先幫你填好名稱、說明與關鍵字。請檢查、修改後存成草稿；之後要再按「發布」才會出現在${g('資料目錄')}。</div></div>
    <div class="wzb ingest"><section><h3 class="h3">從文件擷取</h3>
      <dl class="kv2">${row('檔案', `<span class="mono">${esc(file.name)}</span>`, '')}${row('格式', esc(m.format), 'dct:format')}${row('大小', fmtKB(file.size), 'dcat:byteSize')}${row('頁數', m.pages ? m.pages + ' 頁' : '', '')}${row('字數', m.words ? '約 ' + m.words.toLocaleString() + ' 字' : '', '')}${row('語言', esc(m.language), 'dct:language')}${row('作者', esc(m.author), 'dct:creator')}${row('建立日期', esc(m.created), 'dct:issued')}</dl>
      <h3 class="h3">關鍵字 <small class="pcode mono">dcat:keyword</small></h3><div id="kw" class="kwbox"></div>
      ${m.headings.length ? `<h3 class="h3">章節</h3><ol class="docheads">${m.headings.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>` : ''}
      <h3 class="h3">內容預覽</h3><div class="docprev">${m.preview.slice(0, 6).map((p) => `<p>${esc(p)}</p>`).join('')}</div></section>
      <section id="mf"></section></div>
    <div class="wzf"><button class="btn ghost sm" id="wzc">取消</button><span class="muted" id="afn"></span><span class="spacer"></span><button class="btn" id="save">存成草稿</button></div></div>`, true);
  d.classList.add('xl');
  const drawKw = () => {
    $('#kw', d).innerHTML = kws.map((k, i) => `<span class="kw">${esc(k)}<button type="button" data-kd="${i}" aria-label="移除 ${esc(k)}">✕</button></span>`).join('') + `<input id="kwin" maxlength="20" placeholder="新增關鍵字，按 Enter">`;
    $('#kw', d).querySelectorAll('[data-kd]').forEach((b) => (b.onclick = () => { kws.splice(Number(b.dataset.kd), 1); drawKw(); }));
    $('#kwin', d).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = e.target.value.trim(); if (v && !kws.includes(v)) kws.push(v); drawKw(); $('#kwin', d).focus(); } };
  };
  drawKw();
  const sync = metaForm($('#mf', d), st);
  const gate = () => { const n = st.autoF.size, b = $('#save', d); b.disabled = n > 0; b.textContent = n ? `還有 ${n} 個欄位待確認` : '存成草稿'; const w = $('#afn', d); if (w) w.innerHTML = n ? `<span class="aft">待確認 ${n}</span> 黃色欄位是自動帶入的，請逐一修改或按「內容正確」` : '<span class="ok">✓ 自動帶入的欄位都已確認</span>'; };
  st.onAuto = gate; gate();
  $('#wzc', d).onclick = closeModal;
  $('#save', d).onclick = async () => {
    sync(); if (!st.title.trim()) return toast('請填寫資料集名稱'); if (st.autoF.size) return toast('請先確認自動帶入的欄位');
    $('#save', d).disabled = true;
    try {
      const r = await api('/api/assets', { body: { ...metaBody(st), summary: st.summary, source: 'doc', file_name: file.name, file_bytes: file.size, file_b64: await b64Of(file), keywords: kws, docinfo: m, draft: true, category: '文件', action: '僅限下載', purpose: purposeOf(polTerms(st.pol)) } });
      closeModal(); toast('已存成草稿，尚未發布到目錄'); location.hash = `#/dataset?id=${r.id}`; route();
    } catch (e) { $('#save', d).disabled = false; toast(e.message); }
  };
}
async function ingestFile(file) {
  if (/\.(pdf|docx)$/i.test(file.name)) return ingestDoc(file); // 文件交給文件解析
  let p;
  try { p = await readDataFile(file); } catch (e) { return toast('讀不懂這個檔案：' + e.message); }
  if (!p.rows.length) return toast('檔案裡找不到資料列');
  const cols = colsOf(p.rows);
  const st = { title: file.name.replace(/\.(json|csv)$/i, '').slice(0, 60), summary: '', freq: '不定期', period: '', days: 365, auto: false, creds: new Set(['MembershipCredential']),
    terms: [['用途限制', '依契約約定用途使用'], ['保留期限', '取得後 180 天內刪除'], ['再散布', '不得轉提供第三方']] };
  st.autoF = new Set(['title']);
  const d = modal(`<div class="wz"><div class="wzh"><h2>連接器已解析檔案</h2><div class="muted">已在您的瀏覽器解析，原檔只存在本單位連接器，只會記錄欄位結構與筆數。請確認${g('詮釋資料')}與${g('契約條件')}，存好之後仍只在本機，要再按「發布」才會發布到${g('資料目錄')}。</div></div>
    <div class="wzb ingest"><section><h3 class="h3">解析結果</h3>
      <dl class="kv2"><dt>檔案</dt><dd class="mono">${esc(file.name)}</dd><dt>大小</dt><dd>${fmtKB(file.size)}</dd><dt>資料列</dt><dd><b>${p.rows.length}</b> 筆</dd><dt>欄位</dt><dd>${cols.length} 欄（型別由連接器自動判斷）</dd></dl>
      ${schemaHtml(cols)}<h3 class="h3">前 5 筆</h3>${dataTable(p.rows, 5)}</section>
      <section id="mf"></section></div>
    <div class="wzf"><button class="btn ghost sm" id="wzc">取消</button><span class="muted" id="afn"></span><span class="spacer"></span><button class="btn" id="save">存成草稿</button></div></div>`, true);
  d.classList.add('xl');
  const sync = metaForm($('#mf', d), st);
  const gate = () => { const n = st.autoF.size, b = $('#save', d); b.disabled = n > 0; b.textContent = n ? `還有 ${n} 個欄位待確認` : '存成草稿'; const w = $('#afn', d); if (w) w.innerHTML = n ? `<span class="aft">待確認 ${n}</span> 黃色欄位是自動帶入的，請逐一修改或按「內容正確」` : '<span class="ok">✓ 自動帶入的欄位都已確認</span>'; };
  st.onAuto = gate; gate();
  $('#wzc', d).onclick = closeModal;
  $('#save', d).onclick = async () => {
    sync(); if (!st.title.trim()) return toast('請填寫資料集名稱'); if (st.autoF.size) return toast('請先確認自動帶入的欄位');
    $('#save', d).disabled = true;
    try {
      const r = await api('/api/assets', { body: { ...metaBody(st), source: 'upload', upload: JSON.stringify(p.rows), fmt: 'json', rows_n: p.rows.length, file_bytes: file.size, file_name: file.name, draft: true, category: '交通', action: '僅限下載', purpose: purposeOf(polTerms(st.pol)) } });
      closeModal(); toast('已存成草稿，尚未發布到目錄'); location.hash = `#/dataset?id=${r.id}`; route();
    } catch (e) { $('#save', d).disabled = false; toast(e.message); }
  };
}
async function editMeta(a) {
  const st = { title: a.title, summary: a.summary || '', freq: a.freq || '', period: a.period || '', days: a.policy_days, auto: !!a.auto_approve, creds: new Set(credsOf(a)), terms: termsOf(a).map((t) => [...t]) };
  const d = modal(`<h2>編輯${g('詮釋資料')}與${g('契約條件')}</h2>${a.status === 'published' ? '<p class="muted">已發布的資料集，存檔後資料目錄會同步更新。</p>' : ''}${a.contracts ? `<div class="info" style="margin:10px 0"><b>已有 ${a.contracts} 份生效中的契約（目前是第 ${a.version || 1} 版條件）</b><br>修改契約條件後會升為新版本：既有契約維持簽署時的條件，不會被改掉；新條件只適用於之後的申請。系統會通知這些資料使用者，對方可以選擇改簽為新條件，或照原條件用到期滿。<div class="field" style="margin:10px 0 0"><label for="rnd">如果條件修改是必要的（例如法規或個資要求）</label><select id="rnd"><option value="0">不強制：資料使用者可照原條件用到期滿</option><option value="30">要求 30 天內改簽，逾期契約退役</option><option value="60">要求 60 天內改簽，逾期契約退役</option><option value="90">要求 90 天內改簽，逾期契約退役</option></select></div></div>` : ''}<div id="mf"></div><div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn" id="ok">儲存</button></div>`);
  const sync = metaForm($('#mf', d), st);
  $('#cx', d).onclick = closeModal;
  $('#ok', d).onclick = async () => { sync(); const rnd = $('#rnd', d); const r = await api(`/api/assets/${a.id}/meta`, { body: { ...metaBody(st), renew_days: rnd ? Number(rnd.value) : 0 } }); closeModal();
    toast(r.version ? `已儲存為第 ${r.version} 版條件${r.affected ? `；已通知 ${r.affected} 份既有契約的資料使用者，既有契約維持原條件` : ''}` : '已儲存'); route(); };
}
function confirmPublish(a) {
  const cols = J(a.schema, []);
  const d = modal(`<h2>發布到${g('中介層')}的${g('資料目錄')}？</h2>
    <p class="muted">發布後，其他${g('參與者')}就能在資料目錄看到這份資料集並提出申請。資料本身留在提供者端，只有契約成立後才會${g('點對點')}直接送給對方。</p>
    <div class="pubgrid"><div class="pg send"><h3>會送到中介層（${g('詮釋資料')}）</h3><ul>
      <li>名稱：<b>${esc(a.title)}</b></li><li>說明：${esc(a.summary || '（未填）')}</li><li>提供者：${esc(me.org.name)}</li>
      <li>欄位：${cols.length ? `${cols.length} 欄（${cols.slice(0, 6).map((c) => esc(c.name)).join('、')}${cols.length > 6 ? '…' : ''}）` : '由即時來源提供'}</li>
      <li>筆數：${a.rows_n ?? '即時更新'}・更新頻率：${esc(a.freq)}</li>
      <li>${g('契約條件')}：${credsOf(a).length} 張憑證・效期 ${a.policy_days} 天・${termsOf(a).length} 項使用規範</li></ul></div>
    <div class="pg keep"><h3>留在提供者端，不會送出</h3><ul><li>資料內容${a.rows_n ? `：${a.rows_n} 筆` : ''}</li>${a.file_name ? `<li class="mono">${esc(a.file_name)}${a.file_bytes ? `（${fmtKB(a.file_bytes)}）` : ''}</li>` : ''}<li>正式環境：契約成立後由提供者端連接器直接傳送（測試環境不實際傳送檔案）</li></ul></div></div>
    <label class="cred" id="ackl"><input type="checkbox" id="ack"><b>我已確認以上詮釋資料與契約條件正確</b></label>
    <div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn" id="go" disabled>確認發布</button></div>`);
  $('#cx', d).onclick = closeModal;
  $('#ack', d).onchange = (e) => { $('#go', d).disabled = !e.target.checked; $('#ackl', d).classList.toggle('on', e.target.checked); };
  $('#go', d).onclick = async () => { await api(`/api/assets/${a.id}/publish`, { body: {} }); closeModal(); toast('已發布：中介層資料目錄只收到詮釋資料'); route(); };
}

// ---------------- 資料提供者 ----------------
async function pExchange() {
  const tab = qp('tab') || 'published';
  const [as, tx, cs] = await Promise.all([api('/api/assets'), api('/api/transfers'), api('/api/contracts')]);
  const gst = { local: as.some((a) => a.file_name), pub: as.some((a) => a.file_name && a.status === 'published'), approved: cs.some((c) => !c.ext_id && ['active', 'terminated', 'expired'].includes(c.status)) };
  reqBadge = cs.filter((c) => c.status === 'pending').length;
  shell2('exchange', `<div class="ph"><h1>資料交換</h1></div>
    ${guideCard('provider', gst)}
    ${tabsHtml([['published', '資料集', as.length], ['usage', g('取用狀況'), tx.length]], tab)}
    ${reqBadge ? `<div class="banner"><span class="tag warn">待審</span><b>${reqBadge} 件使用申請等您決定</b><a class="btn ghost sm" href="#/requests">前往請求中心 ›</a></div>` : ''}
    ${tab === 'usage' ? (tx.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr><th>時間</th><th>資料集</th><th>${g('資料使用者', '取用者')}</th><th>${g('契約')}</th><th>筆數</th><th>${g('稽核')}</th><th>${g('資料授權紀錄', '指紋')}</th></tr></thead><tbody>
      ${tx.map((t) => `<tr><td class="nowrap">${time(t.started_at)}</td><td>${esc(t.title)}</td><td>${esc(t.consumer)}</td><td class="mono">${esc(t.contract_no)}</td><td>${t.records ?? '—'}</td><td>${auditTag(t)}</td><td class="mono" title="${esc(t.sha_p || '')}">${t.sha_p ? esc(t.sha_p.slice(0, 12)) + '…' : `<small>${esc(t.message || '')}</small>`}</td></tr>`).join('')}</tbody></table></div>
      <p class="foot">全部由${g('連接器')}自動進行，不需人工操作。資料${g('點對點')}直接送給對方，${g('中介層')}只比對雙方回報的${g('資料授權紀錄')}。</p>` : '<div class="card empty">還沒有人取用。</div>')
    : `${dropzoneHtml()}
      <div class="bar"><span class="muted">共 ${as.length} 筆・已發布 ${as.filter((a) => a.status === 'published').length} 筆</span><span class="spacer"></span><button class="btn ghost sm" id="new">＋ 連接 API 來源</button></div>
      <div class="tblwrap"><table class="tbl2 click"><thead><tr><th>名稱</th><th>${g('契約條件')}</th><th>生效契約</th><th>取用</th><th>狀態</th></tr></thead><tbody>
      ${as.map((a) => `<tr data-go="#/dataset?id=${a.id}"><td><b>${esc(a.title)}</b><div class="sub">${esc(a.summary || '')}</div></td><td><small>${credsOf(a).length} 張憑證・${a.source === 'tcc' ? '中介層登錄' : a.policy_days + ' 天'}・${termsOf(a).length} 項規範</small></td><td>${a.contracts}${a.pending ? ` <span class="tag warn">待審 ${a.pending}</span>` : ''}</td><td>${tx.filter((t) => t.title === a.title).length}</td><td>${pubTag(a)}</td></tr>`).join('')}</tbody></table></div>
      <p class="foot">拖放的原檔只存在本單位連接器，不會送到中介層；按「發布」後，${g('資料目錄')}只記錄${g('詮釋資料')}與契約條件，資料本身不會集中到${g('中介層')}。</p>`}`);
  bindTabs((k) => (location.hash = '#/exchange?tab=' + k));
  bindGuide('provider');
  const nb = $('#new'); if (nb) nb.onclick = publishWizard;
  bindDrop(ingestFile);
  $('#main').querySelectorAll('[data-go]').forEach((r) => (r.onclick = () => (location.hash = r.dataset.go)));
}

async function pDataset() {
  const id = Number(qp('id'));
  const sub = qp('t') || 'content';
  const a = (await api('/api/assets')).find((x) => x.id === id);
  if (!a) { location.hash = '#/exchange'; return; }
  let right = '';
  if (sub === 'content') {
    const s = await api(`/api/assets/${id}/sample`);
    right = `<div class="card"><dl class="kv2"><dt>說明</dt><dd>${esc(a.summary || '—')}</dd><dt>資料來源</dt><dd>${a.source === 'tcc' ? 'Real-Time Traffic Incident API（經資料空間交換）' : a.source === 'upload' || a.source === 'doc' ? '提供者端的本地檔案' : esc(a.source)}</dd><dt>更新頻率</dt><dd>${esc(a.freq)}</dd><dt>涵蓋期間</dt><dd>${esc(a.period || '持續更新')}</dd><dt>資料位置</dt><dd>${locOf(a)}</dd></dl>${assetMetaHtml(a)}</div>
      <div class="dhead"><span class="muted">${esc(s.label)}</span><span class="spacer"></span><b>${s.count} 筆</b></div>${dataTable(s.rows, 20)}`;
  } else if (sub === 'terms') {
    right = `<div class="card"><dl class="kv2"><dt>契約條件名稱</dt><dd>標準契約條件</dd><dt>要求對方持有的${g('憑證')}</dt><dd>${credsOf(a).map((c) => `<div class="cred on"><b>${c}</b><small>${esc((CREDS[c] || ['', ''])[0])}・簽發者 ${esc((CREDS[c] || ['', 'TTC'])[1])}</small></div>`).join('')}</dd>
      <dt>${g('授權效期')}</dt><dd>${a.source === 'tcc' ? '由中介層登錄（CT-920009）' : `自簽署起 ${a.policy_days} 天`}</dd><dt>使用方式</dt><dd>${esc(a.policy_action)}</dd>
      <dt>${g('使用規範')}</dt><dd>${termsHtml(termsOf(a)) || '—'}</dd><dt>核准方式</dt><dd>${a.auto_approve ? '自動核准' : '人工核准'}</dd></dl></div>`;
  } else {
    const tx = await api(`/api/assets/${id}/transfers`);
    right = tx.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr><th>時間</th><th>${g('資料使用者', '取用者')}</th><th>${g('契約')}</th><th>筆數</th><th>${g('稽核')}</th></tr></thead><tbody>${tx.map((t) => `<tr><td>${time(t.started_at)}</td><td>${esc(t.consumer)}</td><td class="mono">${esc(t.contract_no)}</td><td>${t.records ?? '—'}</td><td>${auditTag(t)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">還沒有人取用這份資料集。</div>';
  }
  const banner = a.source === 'tcc' ? '' : a.status === 'published'
    ? `<div class="banner ok"><span class="tag ok okc">已發布</span><span>${g('資料目錄')}上可以看到這份資料集的${g('詮釋資料')}；資料本身留在提供者端。</span></div>`
    : `<div class="banner local"><span class="tag local">草稿</span><span>${a.status === 'hidden' ? '已從資料目錄撤下。' : ''}目前是草稿，${g('中介層')}與其他參與者都看不到。確認內容後按「發布到資料目錄」。</span><span class="spacer"></span><button class="btn" id="pub">發布到資料目錄</button></div>`;
  shell2('exchange', `<div class="ph"><a href="#/${me.role === 'participant' ? 'assets' : 'exchange'}" class="back">‹ ${me.role === 'participant' ? '發布' : '我的資料'}</a></div>
    <div class="dtop"><h1>${esc(a.title)}</h1>${pubTag(a)}<span class="spacer"></span>${a.source === 'tcc' ? '' : '<button class="btn ghost sm" id="edm">編輯詮釋資料</button>'}
      ${a.source !== 'tcc' && a.status === 'published' ? `<button class="btn ghost sm" id="un">從資料目錄撤下</button>` : ''}${a.source !== 'tcc' && a.status !== 'published' ? `<button class="btn danger sm" id="del">刪除</button>` : ''}</div>
    ${banner}<div class="dm"><aside class="dsl sub">${[['content', '內容與檔案'], ['terms', '契約條件'], ['usage', '取用狀況']].map(([k, t]) => `<a class="dsi ${k === sub ? 'on' : ''}" href="#/dataset?id=${id}&t=${k}">${t}</a>`).join('')}</aside><section class="dmain">${right}</section></div>`);
  const un = $('#un'), re = null;
  if (un) un.onclick = async () => { await api(`/api/assets/${id}/unpublish`, { body: {} }); toast('已從資料目錄撤下'); route(); };
  if (re) re.onclick = () => confirmPublish(a);
  const pb = $('#pub'); if (pb) pb.onclick = () => confirmPublish(a);
  const dl = $('#del'); if (dl) dl.onclick = () => deleteAsset(a);
  const em = $('#edm'); if (em) em.onclick = () => editMeta(a);
}

async function publishWizard() {
  const auths = await api('/api/source-auth');
  const st = { step: 0, source: 'http', cfg: { url: '', auth: 'none', path: '', key_name: '', token_url: '' }, secret: {}, test: null, auths, upload: null, title: '', summary: '', freq: '即時（持續更新）', p1: '', p2: '', creds: new Set(['MembershipCredential']), days: 365, auto: false,
    terms: [] };
  st.pol = polInit([]);
  const d = modal('', true); d.classList.add('xl');
  const draw = () => {
    d.innerHTML = wiz('建立資料集', '一份資料集是對外發布的一個單位，授權是簽在資料集上，不是簽在個別檔案上。', ['選擇資料來源', '目錄資訊（詮釋資料）', '契約條件'], st.step);
    const B = $('#wzb', d), S = $('#wzs', d), N = $('#wznext', d), K = $('#wzback', d);
    $('#wzc', d).onclick = closeModal; K.hidden = st.step === 0; K.onclick = () => { st.step--; draw(); };
    if (st.step === 0) {
      const c = st.cfg, au = c.auth;
      const kinds = [['http', 'API 端點', '連接器在每次交換時呼叫這個 API，取得最新資料'], ['upload', '檔案', '選一個 JSON 檔（3 MB 以內），適合不常變動的資料']];
      B.innerHTML = `<div class="srcs">${kinds.map(([id, t, sub]) => `<label class="srcc ${st.source === id ? 'on' : ''}"><input type="radio" name="src" value="${id}" ${st.source === id ? 'checked' : ''}><b>${t}</b><small>${sub}</small></label>`).join('')}</div>
        ${st.source === 'http' ? `<div class="stack apif">
          <div class="field"><label>API 網址 *</label><input id="aurl" type="url" placeholder="https://api.example.com/v1/events?city=Taipei" value="${esc(c.url)}"></div>
          <div class="row2">
            <div class="field"><label>認證方式</label><select id="aauth">${Object.entries(st.auths).map(([k, v]) => `<option value="${k}" ${au === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
            ${au === 'header' || au === 'query' ? `<div class="field"><label>${au === 'header' ? '標頭名稱' : '參數名稱'}</label><input id="akn" value="${esc(c.key_name || (au === 'query' ? 'api_key' : 'X-API-Key'))}"></div>` : ''}
            <div class="field"><label>資料所在欄位<small class="faint">（選填）</small></label><input id="apath" placeholder="例如 data.items，空白則自動判斷" value="${esc(c.path)}"></div>
          </div>
          ${au === 'header' || au === 'query' || au === 'bearer' ? `<div class="field"><label>${au === 'bearer' ? 'Token' : 'API Key'} *</label><input id="akey" type="password" autocomplete="off" value="${esc(st.secret.key || '')}"></div>` : ''}
          ${au === 'oauth2' ? `<div class="field"><label>Token 網址 *</label><input id="atok" type="url" placeholder="https://auth.example.com/oauth/token" value="${esc(c.token_url || '')}"></div>
            <div class="row2"><div class="field"><label>Client ID *</label><input id="acid" autocomplete="off" value="${esc(st.secret.client_id || '')}"></div><div class="field"><label>Client Secret *</label><input id="acs" type="password" autocomplete="off" value="${esc(st.secret.client_secret || '')}"></div></div>` : ''}
          ${au !== 'none' ? '<p class="faint keyhint">🔒 金鑰加密保存在本組織的連接器，只在交換資料時使用；不會出現在目錄，也不會交給中介層或對方。</p>' : ''}
          <div class="row" style="gap:12px;align-items:center"><button type="button" class="btn ghost sm" id="atest">測試連線</button><span id="ares" class="muted">${st.test ? `<span class="okt">✓ 連線成功：${st.test.count} 筆資料、${st.test.fields.length} 個欄位（${st.test.ms} ms）</span>` : '送出前請先測試連線'}</span></div>
          ${st.test && st.test.fields.length ? `<div class="apiprev"><small class="faint">偵測到的欄位</small><div>${st.test.fields.map((f) => `<code>${esc(f)}</code>`).join(' ')}</div></div>` : ''}
        </div>` : `<div class="field" id="upf"><label>選擇 JSON 檔</label><input id="up" type="file" accept=".json,application/json"></div>`}
        <p class="muted">資料不會上傳到中介層；連接器只有在契約有效時，才把資料直接送給取用者。</p>`;
      const save = () => {
        if (st.source !== 'http') return;
        const v = (id) => { const e = $('#' + id, d); return e ? e.value.trim() : undefined; };
        Object.assign(c, { url: v('aurl') ?? c.url, path: v('apath') ?? c.path, key_name: v('akn') ?? c.key_name, token_url: v('atok') ?? c.token_url });
        if (v('akey') !== undefined) st.secret.key = v('akey');
        if (v('acid') !== undefined) { st.secret.client_id = v('acid'); st.secret.client_secret = v('acs'); }
      };
      B.querySelectorAll('input[name=src]').forEach((r) => (r.onchange = () => { save(); st.source = r.value; draw(); }));
      const aa = $('#aauth', d); if (aa) aa.onchange = () => { save(); c.auth = aa.value; c.key_name = ''; st.secret = {}; st.test = null; draw(); };
      B.querySelectorAll('.apif input').forEach((i) => (i.oninput = () => { if (st.test) { st.test = null; $('#ares', d).textContent = '設定已變更，請重新測試連線'; } }));
      const at = $('#atest', d); if (at) at.onclick = async () => {
        save(); at.disabled = true; $('#ares', d).textContent = '連線中…';
        try { st.test = await api('/api/source-test', { body: { cfg: c, secret: st.secret } }); draw(); }
        catch (e) { at.disabled = false; $('#ares', d).innerHTML = `<span class="errt">✗ ${esc(e.message)}</span>`; }
      };
      const up = $('#up', d); if (up) up.onchange = async () => { const f = up.files[0]; if (f && f.size <= 3e6) st.upload = await f.text(); else if (f) toast('檔案超過 3 MB'); };
      S.textContent = ''; N.onclick = () => {
        save();
        if (st.source === 'upload' && !st.upload) return toast('請選擇要上傳的 JSON 檔');
        if (st.source === 'http' && !st.test) return toast('請先按「測試連線」確認 API 可以讀取');
        if (st.source === 'http' && !st.summary && st.test.fields.length) st.summary = `欄位：${st.test.fields.slice(0, 12).join('、')}`;
        st.step = 1; draw();
      };
    } else if (st.step === 1) {
      B.innerHTML = `<div class="stack"><div class="field"><label>名稱 *</label><input id="ti" maxlength="60" value="${esc(st.title)}" placeholder="例如：轄區即時交通事件"></div>
        <div class="field"><label>說明</label><textarea id="su" maxlength="300" placeholder="請用 1–3 句說明：資料內容、涵蓋範圍、適合的用途（建議 50–150 字）">${esc(st.summary)}</textarea></div>
        <div class="row2"><div class="field"><label>資料涵蓋期間 起</label><input id="p1" type="date" value="${st.p1}"></div><div class="field"><label>資料涵蓋期間 迄</label><input id="p2" type="date" value="${st.p2}"></div><div class="field"><label>更新頻率</label>${freqHtml('fq', st.freq)}</div></div></div>`;
      const save = () => { st.title = $('#ti', d).value; st.summary = $('#su', d).value; st.p1 = $('#p1', d).value; st.p2 = $('#p2', d).value; st.freq = $('#fq', d).value; };
      K.onclick = () => { save(); st.step--; draw(); };
      N.onclick = () => { save(); if (!st.title.trim()) return toast('請填寫名稱'); st.step = 2; draw(); };
    } else {
      B.innerHTML = `<div class="stack"><div class="field"><label>要求對方持有的憑證</label>${Object.entries(CREDS).map(([k, [t, i]]) => `<label class="cred ${st.creds.has(k) ? 'on' : ''}"><input type="checkbox" data-cr="${k}" ${st.creds.has(k) ? 'checked' : ''} ${k === 'MembershipCredential' ? 'disabled' : ''}><b>${k}</b><small>${esc(t)}・簽發者 ${esc(i)}</small></label>`).join('')}</div>
        <div class="field" style="max-width:320px"><label>授權效期 *</label><select id="dy">${[[30, '自簽署起 30 天'], [90, '自簽署起 3 個月'], [180, '自簽署起 6 個月'], [365, '自簽署起 12 個月']].map(([v, t]) => `<option value="${v}" ${st.days === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        ${polHtml(st)}
        <label class="cred ${st.auto ? 'on' : ''}"><input type="checkbox" id="au" ${st.auto ? 'checked' : ''}><b>${g('自動核准', '收到申請時自動核准')}</b><small>試用時方便一個人走完流程；正式環境建議人工核准</small></label></div>`;
      const sync = () => { polSync(B, st); st.days = Number($('#dy', d).value); st.auto = $('#au', d).checked; };
      B.querySelectorAll('[data-cr]').forEach((c) => (c.onchange = () => { sync(); c.checked ? st.creds.add(c.dataset.cr) : st.creds.delete(c.dataset.cr); draw(); }));
      polBind(B, st, () => { sync(); draw(); });
      $('#au', d).onchange = () => { sync(); draw(); };
      K.onclick = () => { sync(); st.step--; draw(); };
      S.textContent = '存好後仍只在本機，要再按「發布」才會發布到資料目錄';
      N.textContent = '存成草稿';
      N.onclick = async () => {
        sync(); N.disabled = true;
        try {
          await api('/api/assets', { body: { title: st.title, summary: st.summary, source: st.source, upload: st.upload, cfg: st.source === 'http' ? st.cfg : undefined, secret: st.source === 'http' ? st.secret : undefined, days: st.days, freq: st.freq, auto: st.auto, category: '交通',
            action: '僅限下載', draft: true, purpose: purposeOf(polTerms(st.pol)), creds: [...st.creds], terms: polTerms(st.pol), period: st.p1 || st.p2 ? `${st.p1 || '—'} ～ ${st.p2 || '—'}` : '' } });
          closeModal(); toast('已存成草稿，尚未發布到目錄'); location.hash = '#/exchange'; route();
        } catch (e) { N.disabled = false; toast(e.message); }
      };
    }
  };
  draw();
}

async function pRequests2() {
  const cs = await api('/api/contracts');
  const pend = cs.filter((c) => c.status === 'pending'), rest = cs.filter((c) => c.status !== 'pending');
  reqBadge = pend.length;
  shell2('requests', `<div class="ph"><h1>請求中心</h1><span class="muted">其他${g('參與者')}的${g('契約')}申請。對方已出示要求的${g('憑證')}；核准後契約即成立。</span></div>
    <h2 class="h2">待審申請 <span class="faint">${pend.length} 件</span></h2>
    ${pend.length ? pend.map((c) => `<div class="card req"><dl class="kv2"><dt>申請者</dt><dd><b>${esc(c.consumer)}</b></dd><dt>申請資料</dt><dd>${esc(c.title)}</dd><dt>出示的${g('憑證')}</dt><dd><span class="mono okt">✓ MembershipCredential</span>（已由中介層驗證）</dd><dt>用途</dt><dd>${esc(c.purpose)}</dd><dt>使用政策</dt><dd>${esc(c.policy_action)}・${c.policy_days} 天</dd>${verHtml(c)}${noteHtml(c)}<dt>申請時間</dt><dd>${time(c.created_at)}</dd></dl>
      <div class="acts"><button class="btn ghost" data-no="${c.id}">婉拒</button><button class="btn" data-ok="${c.id}">核准</button></div></div>`).join('') : '<div class="card empty">目前沒有待審的申請。</div>'}
    <h2 class="h2" style="margin-top:32px">${g('契約')}</h2>
    ${rest.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr><th>${g('契約')}</th><th>資料集</th><th>${g('資料使用者')}</th><th>狀態</th><th>有效至</th><th>最近取用</th><th></th></tr></thead><tbody>
      ${rest.map((c) => `<tr><td class="mono">${esc(c.no)}</td><td>${esc(c.title)}</td><td>${esc(c.consumer)}</td><td>${tag(c.status)}</td><td>${date(c.expires_at)}</td><td>${c.last ? time(c.last.finished_at) : '—'}</td>
        <td>${c.status === 'active' && !c.ext_id ? `<button class="btn danger sm" data-end="${c.id}" data-no="${esc(c.no)}">終止</button>` : c.ext_id ? '<small class="faint">由中介層管理</small>' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">還沒有契約。</div>'}`);
  $('#main').querySelectorAll('[data-ok]').forEach((b) => (b.onclick = async () => { await api(`/api/contracts/${b.dataset.ok}/approve`, { body: {} }); toast('已核准，契約成立'); route(); }));
  $('#main').querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => rejectDlg(b.dataset.no)));
  $('#main').querySelectorAll('[data-end]').forEach((b) => (b.onclick = () => {
    const m = modal(`<h2>終止契約 ${esc(b.dataset.no)}？</h2><p>終止後，對方再取用會被中介層拒絕（403）。</p><div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn danger" id="go">終止契約</button></div>`);
    $('#cx', m).onclick = closeModal; $('#go', m).onclick = async () => { await api(`/api/contracts/${b.dataset.end}/terminate`, { body: {} }); closeModal(); toast('契約已終止'); route(); };
  }));
  timers.push(setInterval(async () => { if (!$('#modal').hidden) return; const n = (await api('/api/contracts')).filter((c) => c.status === 'pending').length; if (n !== pend.length) route(); }, 3000));
}

async function pData() {
  const as = await api('/api/assets');
  const id = Number(qp('id')) || as[0]?.id;
  const a = as.find((x) => x.id === id);
  let right = '<div class="card empty">還沒有資料。</div>';
  if (a) {
    const s = await api(`/api/assets/${a.id}/sample`);
    right = `<div class="dhead"><span class="tag">本機資料</span><span class="muted">${esc(s.label)}</span><span class="spacer"></span><b>${s.count} 筆</b><span class="muted">・${s.rows[0] ? Object.keys(s.rows[0]).length : 0} 欄</span></div>${dataTable(s.rows)}
      <p class="foot">資料留在本連接器，不上傳到中心；只有在契約有效時，才由連接器直接送給取用者。</p>`;
  }
  shell2('data', `<div class="ph"><h1>資料管理</h1></div>
    <div class="dm"><aside class="dsl"><div class="grp">本機資料 <small>${as.length} Datasets</small></div>
      ${as.map((x) => `<a class="dsi ${x.id === id ? 'on' : ''}" href="#/data?id=${x.id}"><span class="dot ${x.status === 'published' ? 'pub' : ''}"></span>${esc(x.title)}</a>`).join('')}
      <p class="legend">綠點＝已發布（資料目錄只有資料說明）；灰點＝草稿。</p>${dropzoneHtml(true)}</aside>
    <section class="dmain">${a ? `<div class="dtitle"><h2>${esc(a.title)}</h2><a class="btn ghost sm" href="#/dataset?id=${a.id}&t=terms">契約條件</a></div>` : ''}${right}</section></div>`);
}

// ======================================================================
// 參與者雲端連接器（第三版）：一個連接器同時能提供與取得資料，功能對照 Eclipse EDC
// 總覽／資料目錄（Catalog）／我的資料（Assets）／契約（Contract Negotiation & Agreement）／傳輸（Transfer Process）／稽核紀錄
// ======================================================================
const XNAV = [['home', '總覽'], ['catalog', '目錄'], ['assets', '發布'], ['contracts', '契約'], ['transfers', '傳輸'], ['audit', '紀錄']];
const edc = () => ''; // EDC 對照名詞不在介面顯示（對照表見技術文件）
const dirTag = (as) => as === 'provider' ? '<span class="tag dirp">↑ 提供</span>' : '<span class="tag dirc">↓ 取得</span>';
const peerOf = (x) => x.as === 'provider' ? x.consumer : x.provider;
async function xLoad() {
  const [as, cat, cs, tx] = await Promise.all([api('/api/assets'), api('/api/catalog'), api('/api/contracts'), api('/api/transfers')]);
  reqBadge = cs.filter((c) => c.as === 'provider' && c.status === 'pending').length;
  return { as, cat, cs, tx };
}
function xGuideSteps(d, role) {
  if (role === 'provider') return [
    ['認識你的組織與憑證', '按左上方組織名稱，看本組織的 DID 與會員憑證：誰發的、憑什麼發。', seen('creds'), 'creds'],
    ['選擇本地檔案產生資料說明', '到「發布」，選擇 JSON、CSV、PDF 或 Word 檔；瀏覽器會讀出資料說明（檔案不上傳），填好使用條件後存成草稿。', d.as.some((a) => a.source !== 'tcc' && a.file_name), '#/assets'],
    ['確認後發布到資料目錄', '打開剛存好的資料集，按「發布到資料目錄」。只有資料說明會送到中介層，資料留在提供者端。', d.as.some((a) => a.source !== 'tcc' && a.status === 'published'), '#/assets'],
    ['核准契約協商', '其他參與者申請使用時，到「契約」看對方出示的憑證與用途，按「核准」後契約成立。', d.cs.some((c) => c.as === 'provider' && !c.ext_id && c.status !== 'pending'), '#/contracts'],
    ['查看傳輸與稽核', '對方取得資料後，在「傳輸」看每次或持續傳輸的狀況，在「紀錄」確認雙方指紋一致。', seen('audit'), '#/audit']
  ];
  return [
    ['認識你的組織與憑證', '按左上方組織名稱，看本組織的 DID 與會員憑證：誰發的、憑什麼發。', seen('creds'), 'creds'],
    ['查詢資料目錄', '到「目錄」看其他參與者發布的資料集、更新頻率與契約條件。', seen('catalog'), '#/catalog'],
    ['協商契約', '找到需要的資料按「協商契約」，接受契約條件、出示憑證後送出；等提供者核准。', d.cs.some((c) => c.as === 'consumer'), '#/catalog'],
    ['取得資料', '契約生效後到「契約」按「取得資料」：檔案選單次傳輸，即時 API 選持續傳輸。', d.tx.some((t) => t.as === 'consumer' && t.status === 'done') || d.st.some((x) => x.as === 'consumer' && x.calls > 0), '#/contracts'],
    ['確認稽核一致', '到「紀錄」確認雙方資料授權紀錄比對一致。', seen('audit'), '#/audit']
  ];
}

async function xHome() {
  const d = await xLoad();
  const mine = d.as.filter((a) => a.status === 'published').length, local = d.as.filter((a) => a.status !== 'published').length;
  const act = d.cs.filter((c) => c.status === 'active'), pin = d.cs.filter((c) => c.as === 'provider' && c.status === 'pending');
  const done = d.tx.filter((t) => t.status === 'done'), ok = done.filter((t) => t.audit === 'MATCHED').length, run = d.tx.filter((t) => t.status === 'running').length;
  const sts = await api('/api/streams'), son = sts.filter((x) => x.status === 'started').length;
  d.st = sts;
  const grole = localStorage.getItem('guide-role') || 'consumer';
  const steps = xGuideSteps(d, grole);
  const tiles = [
    ['catalog', '目錄', '查詢其他參與者發布的資料', `${d.cat.filter((a) => !a.own && !a.open).length}`, `筆可協商${d.cat.some((a) => a.open) ? `・${d.cat.filter((a) => a.open).length} 筆開放資料` : ''}`, 'Catalog（DSP）'],
    ['assets', '發布', '發布資料說明、設定使用條件', `${mine}`, `已發布・${local} 筆草稿`, 'Assets・Policies'],
    ['contracts', '契約', '協商、核准、終止', `${act.length}`, `生效中${pin.length ? `・<b class="warnt">${pin.length} 件待我核准</b>` : ''}`, 'Contract Negotiation'],
    ['transfers', '傳輸', '單次或持續（即時 API）點對點傳送', `${d.tx.length + sts.length}`, `筆${son ? `・<b class="okt">${son} 個持續傳輸中</b>` : ''}${run ? `・<b class="warnt">${run} 筆進行中</b>` : ''}`, 'Transfer Process・EDR'],
    ['audit', '紀錄', '雙方資料授權紀錄比對', `${ok}/${done.length}`, '比對一致', '中介層稽核']
  ];
  shell2('home', `<div class="ph"><h1>${esc(me.org.name)}</h1></div>
    ${xGuideCard(steps, grole)}
    ${pin.length ? `<div class="banner"><span class="tag warn">待核准</span><b>${pin.length} 件契約協商等您決定</b><span class="muted">其他參與者申請使用本組織的資料</span><a class="btn ghost sm" href="#/contracts">前往契約 ›</a></div>` : ''}
    <div class="flow">${tiles.map(([k, t, s2, n, u, e], i) => `<a class="ftile" href="#/${k}"><span class="fn">${i + 1}</span><b>${t}</b><small>${s2}</small><div class="fbig">${n}<span>${u}</span></div>${edc(e)}</a>${i < tiles.length - 1 ? '<span class="farr" aria-hidden="true">›</span>' : ''}`).join('')}</div>
    <h2 class="h2" style="margin-top:28px">最近的傳輸</h2>
    ${d.tx.length ? `<div class="tblwrap"><table class="tbl2 click"><thead><tr><th>時間</th><th>方向</th><th>資料集</th><th>對象</th><th>筆數</th><th>${g('稽核')}</th></tr></thead><tbody>
      ${d.tx.slice(0, 6).map((t) => `<tr data-tx="${t.id}"><td class="nowrap">${time(t.started_at)}</td><td>${dirTag(t.as)}</td><td>${esc(t.title)}</td><td>${esc(peerOf(t))}</td><td>${t.records ?? '—'}</td><td>${auditTag(t)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty">還沒有任何傳輸。照上方使用指引，先到「目錄」協商一份契約。</div>'}`);
  bindXGuide();
  $('#main').querySelectorAll('[data-tx]').forEach((r) => (r.onclick = () => txDetail(r.dataset.tx)));
}
const CHEV = (up) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}"/></svg>`;
// ---------- 操作導覽：每頁第一次進來自動播放，之後可按「操作導覽」重看 ----------
// 每一步：[可能的元素（依序找第一個存在的）, 標題, 說明]
const TOURS = {
  home: [['#gopen, .guide', '使用指引', '不知道從哪裡開始？打開這裡，選「取得資料」或「提供資料」，照編號做就好。'], ['.flow', '五個功能', '目錄、發布、契約、傳輸、紀錄，就是資料交換的完整流程，按任一張卡片前往。'], ['#orgb', '組織與憑證', '按這裡看本組織的身分與憑證；可以切換代表的組織來體驗另一方。']],
  catalog: [['.search', '搜尋資料', '輸入關鍵字，找其他參與者發布的資料。'], ['.chips', '篩選', '依類型（共享資料要協商契約、開放資料可直接取用）或提供者篩選。'], ['[data-neg], [data-open], [data-fetch]', '取得資料', '共享資料按「協商契約」，送出申請等提供者核准；開放資料按「直接取用」立即拿到。']],
  assets: [['#dropz', '發布資料', '選擇或拖放本地檔案，瀏覽器會讀出資料說明草稿。原檔只存在本單位連接器，資料留在提供者端。'], ['.tbl2', '我的資料集', '按任一列看內容、編輯說明與契約條件；確認後按「發布」才會出現在資料目錄。'], ['[data-tab]', '我取得的資料', '切到這裡看從其他參與者收到的資料，可以預覽和下載。']],
  contracts: [['.tbl2, .card.empty', '契約清單', '每份契約寫明誰可以用哪份資料、條件與效期。別人向你申請時會顯示「待核准」。'], ['[data-ok], [data-fetch], [data-end]', '契約動作', '資料提供者按「核准」；資料使用者在契約生效後按「取得資料」；需要時可「終止」。'], ['.tbl2 tr, .card.empty', '協議文件', '契約成立後可以下載自動填好的資料共享協議（Word）。']],
  transfers: [['.tbl2, .card.empty, #stlist', '傳輸紀錄', '每次取得資料都會留下一筆，點進去可以看五個步驟的進度與結果。'], ['#stlist, .tabs2', '持續傳輸', '即時 API 可以開「持續傳輸」，連接器會定時取用，隨時可以暫停或終止。']],
  audit: [['.stats', '稽核結果', '雙方連接器各自算資料授權紀錄，中介層比對；一致就代表資料沒有在途中被改動。'], ['.tbl2, .card.empty', '每筆紀錄', '點任一列看雙方指紋與細節，被拒絕的傳輸也會記錄。'], ['#csv, #csv2', '匯出', '可以匯出成 CSV，交給稽核或主管機關。']],
  members: [['#add', '新增成員', '組織管理員在這裡幫同事開帳號，對方第一次登入會設定自己的密碼。'], ['.permsel', '權限', '設定每個人能「提供＋取得」、只能提供或只能取得。'], ['#showoff', '已停用', '停用的成員預設隱藏，勾選這裡才會顯示。']]
};
let tourState = null;
function tourHook(page) {
  const steps = TOURS[page]; if (!steps) return;
  const ph = $('#main .ph');
  if (ph && !$('#tourbtn')) { const b = document.createElement('button'); b.className = 'tourbtn'; b.id = 'tourbtn'; b.innerHTML = '？ 操作導覽'; b.onclick = () => tourStart(page); ph.appendChild(b); }
  if (!localStorage.getItem('tour-' + page) && !me.mustChange && $('#modal').hidden) tourStart(page);
}
function tourStart(page) {
  const steps = (TOURS[page] || []).map(([sel, t, d]) => [sel.split(',').map((x) => x.trim()).map((x) => $(x)).find(Boolean), t, d]).filter((x) => x[0]);
  if (!steps.length) return;
  localStorage.setItem('tour-' + page, '1');
  tourState = { steps, i: 0 }; tourShow();
}
function tourEnd() { document.querySelectorAll('.tourmask,.tourtip').forEach((e) => e.remove()); document.querySelectorAll('.tourhl').forEach((e) => e.classList.remove('tourhl')); tourState = null; }
function tourShow() {
  document.querySelectorAll('.tourmask,.tourtip').forEach((e) => e.remove()); document.querySelectorAll('.tourhl').forEach((e) => e.classList.remove('tourhl'));
  const { steps, i } = tourState, [el, t, d] = steps[i];
  el.scrollIntoView({ block: 'center', behavior: 'instant' });
  const r = el.getBoundingClientRect(), pad = 6;
  const mask = document.createElement('div'); mask.className = 'tourmask';
  Object.assign(mask.style, { top: (r.top - pad) + 'px', left: (r.left - pad) + 'px', width: (r.width + pad * 2) + 'px', height: (Math.min(r.height, window.innerHeight - 40) + pad * 2) + 'px' });
  mask.onclick = (e) => e.stopPropagation();
  const tip = document.createElement('div'); tip.className = 'tourtip'; tip.setAttribute('role', 'dialog');
  tip.innerHTML = `<div class="tth"><span class="ttn">${i + 1}/${steps.length}</span><b>${esc(t)}</b></div><p>${esc(d)}</p><div class="ttf"><button class="lnk" id="tskip">略過導覽</button><span class="spacer"></span>${i ? '<button class="btn ghost sm" id="tprev">上一步</button>' : ''}<button class="btn sm" id="tnext">${i === steps.length - 1 ? '完成' : '下一步'}</button></div>`;
  document.body.append(mask, tip);
  const below = r.bottom + 220 < window.innerHeight;
  tip.style.top = (below ? Math.min(r.top + Math.min(r.height, window.innerHeight - 40) + pad + 12, window.innerHeight - 200) : Math.max(12, r.top - pad - 12 - tip.offsetHeight)) + 'px';
  tip.style.left = Math.max(12, Math.min(window.innerWidth - tip.offsetWidth - 12, r.left)) + 'px';
  $('#tskip').onclick = tourEnd;
  $('#tnext').onclick = () => { if (tourState.i < steps.length - 1) { tourState.i++; tourShow(); } else tourEnd(); };
  const pv = $('#tprev'); if (pv) pv.onclick = () => { tourState.i--; tourShow(); };
  $('#tnext').focus();
}
document.addEventListener('keydown', (e) => { if (tourState && e.key === 'Escape') tourEnd(); });
window.addEventListener('hashchange', () => tourState && tourEnd());
window.addEventListener('resize', () => tourState && tourShow());

// 使用指引：編號卡片，不強迫依序；滑鼠移到哪一步，就在畫面上標出要點哪裡，並說明怎麼做
const GTARGET = { creds: '#orgb', '#/catalog': '.tnav a[href="#/catalog"]', '#/assets': '.tnav a[href="#/assets"]', '#/contracts': '.tnav a[href="#/contracts"]', '#/transfers': '.tnav a[href="#/transfers"]', '#/audit': '.tnav a[href="#/audit"]' };
function xGuideCard(steps, role) {
  const key = 'guide-open-participant';
  const n = steps.filter((x) => x[2]).length;
  const roleSw = `<div class="gsw" role="tablist" aria-label="選擇指引">${[['consumer', '取得資料'], ['provider', '提供資料']].map(([k, t]) => `<button role="tab" data-grole="${k}" class="${role === k ? 'on' : ''}" aria-selected="${role === k}">${t}</button>`).join('')}</div>`;
  if (sessionStorage.getItem(key) !== '1') return `<button class="guide-mini" id="gopen" aria-label="展開使用指引">${ICON.conn(18, 'currentColor')}使用指引・${role === 'provider' ? '提供資料' : '取得資料'} ${n}/${steps.length}${CHEV(false)}</button>`;
  return `<section class="guide" aria-label="使用指引"><div class="gh"><div><b>使用指引：${role === 'provider' ? '提供資料' : '取得資料'}</b><div class="muted gsub">滑鼠移到任一步驟，畫面會標出要點哪裡；按卡片直接前往</div></div>${roleSw}<span class="spacer"></span><span class="muted">已完成 ${n}/${steps.length}</span><button class="iconbtn gfold" id="gclose" aria-label="收合使用指引" title="收合">${CHEV(true)}</button></div>
    <ol class="gsteps gcards">${steps.map(([t, dsc, dn, a], i) => `<li tabindex="0" role="button" data-gact="${a}" data-gi="${i + 1}" data-gt="${esc(t)}" data-gd="${esc(dsc)}" class="${dn ? 'done' : ''}"><span class="gn">${i + 1}</span><div><b>${t}${dn ? ' <span class="gok" title="已完成">✓</span>' : ''}</b><small>${dsc}</small></div></li>`).join('')}</ol></section>`;
}
function gPoint(li) {
  gUnpoint();
  const sel = GTARGET[li.dataset.gact]; const el = sel && $(sel); if (!el) return;
  el.classList.add('gpoint');
  const r = el.getBoundingClientRect(), tip = document.createElement('div');
  tip.className = 'gtip'; tip.id = 'gtip';
  tip.innerHTML = `<b>步驟 ${li.dataset.gi}：點這裡</b><span>${li.dataset.gd}</span>`;
  document.body.appendChild(tip);
  const w = tip.offsetWidth;
  tip.style.top = (r.bottom + window.scrollY + 12) + 'px';
  tip.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + 'px';
  tip.style.setProperty('--ax', (r.left + r.width / 2 - parseFloat(tip.style.left)) + 'px');
}
function gUnpoint() { document.querySelectorAll('.gpoint').forEach((e) => e.classList.remove('gpoint')); const t = $('#gtip'); if (t) t.remove(); }
function bindXGuide() {
  const key = 'guide-open-participant';
  const c = $('#gclose'); if (c) c.onclick = () => { sessionStorage.removeItem(key); gUnpoint(); route(); };
  const o = $('#gopen'); if (o) o.onclick = () => { sessionStorage.setItem(key, '1'); route(); };
  $('#main').querySelectorAll('[data-grole]').forEach((b) => (b.onclick = () => { localStorage.setItem('guide-role', b.dataset.grole); route(); }));
  $('#main').querySelectorAll('.gcards li').forEach((li) => {
    li.onmouseenter = li.onfocus = () => gPoint(li);
    li.onmouseleave = li.onblur = gUnpoint;
    li.onclick = li.onkeydown = (e) => {
      if (e.type === 'keydown' && e.key !== 'Enter') return;
      gUnpoint(); const a = li.dataset.gact;
      if (a === 'creds') orgDialog(); else location.hash = a;
    };
  });
}
window.addEventListener('hashchange', () => gUnpoint());
// 每頁頂端的一行說明＋下一步提示
const xHint = (txt) => `<div class="hint"><span class="hi">i</span><span>${txt}</span></div>`;

async function xCatalog() {
  const d = await xLoad();
  const kw = (qp('q') || '').trim(), pf = Number(qp('p')) || 0, ty = qp('t') || '';
  const provs = [...new Map(d.cat.map((a) => [a.org_id, { id: a.org_id, name: a.provider, en: a.provider_en, n: d.cat.filter((x) => x.org_id === a.org_id).length }])).values()];
  const list = d.cat.filter((a) => (!ty || (ty === 'open') === !!a.open) && (!pf || a.org_id === pf) && (!kw || (a.title + a.summary + a.provider + (a.provider_en || '')).toLowerCase().includes(kw.toLowerCase())));
  shell2('catalog', `<div class="ph"><h1>目錄</h1>${edc('Catalog Request（DSP）')}</div>
    ${xHint(`各${g('參與者')}發布的資料項目。<span class="tag shr">共享資料（Shared Data）</span> 要先協商契約；<span class="tag opn">開放資料（Open Data）</span> 不需契約，按「直接取用」即可。`)}
    <div class="bar"><label class="search" style="flex:1;margin:0">${ICON.search}<input id="kw" value="${esc(kw)}" placeholder="搜尋資料名稱、說明或提供者" aria-label="搜尋資料目錄"></label></div>
    <div class="chips"><a class="chip ${ty ? '' : 'on'}" href="#/catalog">全部類型 <small>${d.cat.length}</small></a><a class="chip ${ty === 'shared' ? 'on' : ''}" href="#/catalog?t=shared">共享資料（Shared Data） <small>${d.cat.filter((a) => !a.open).length}</small></a><a class="chip ${ty === 'open' ? 'on' : ''}" href="#/catalog?t=open">開放資料（Open Data） <small>${d.cat.filter((a) => a.open).length}</small></a></div>
    <div class="chips"><a class="chip ${pf ? '' : 'on'}" href="#/catalog${kw ? '?q=' + encodeURIComponent(kw) : ''}">全部 <small>${d.cat.length}</small></a>${provs.map((p) => `<a class="chip ${pf === p.id ? 'on' : ''}" href="#/catalog?p=${p.id}${kw ? '&q=' + encodeURIComponent(kw) : ''}">${esc(p.name)} <small>${p.n}</small></a>`).join('')}</div>
    ${list.length ? `<div class="grid2">${list.map((a) => {
      const c = a.contract, on = c && c.status === 'active', pend = c && c.status === 'pending';
      return `<article class="card dsx"><div class="row" style="justify-content:space-between;gap:8px"><h2>${esc(a.title)}</h2>${a.open ? '<span class="tag opn">開放資料（Open Data）</span>' : '<span class="tag shr">共享資料（Shared Data）</span>'}${a.open ? '' : a.live ? '<span class="tag a">即時</span>' : a.source === 'upload' ? '<span class="tag">檔案</span>' : a.source === 'doc' ? '<span class="tag">文件</span>' : '<span class="tag">示範資料</span>'}</div>
        <div class="prov"><b>${esc(a.provider)}</b></div>
        <p class="sub">${esc(a.summary || '')}</p>
        ${a.open ? '' : assetMetaHtml(a, true)}
        ${a.open ? `<dl class="kv3"><dt>更新</dt><dd>${esc(a.freq)}</dd><dt>資料位置</dt><dd>${locOf(a)}</dd><dt>取用方式</dt><dd>免契約，以本單位的 TDX 會員金鑰呼叫公開 API</dd><dt>授權</dt><dd>政府資料開放授權條款</dd></dl>
        <div class="acts"><span class="spacer"></span><button class="btn opn" data-open="${a.id}">直接取用</button></div></article>` : `<dl class="kv3"><dt>更新</dt><dd>${esc(a.freq)}</dd><dt>資料位置</dt><dd>${locOf(a)}</dd>${SHOW_FEE ? `<dt>費用</dt><dd>${/免費/.test(feeText(a)) ? '免費' : `<b>${esc(feeText(a))}</b>`}</dd>` : ''}<dt>${g('契約條件')}</dt><dd>${credsOf(a).length} 張憑證・${a.contract && a.contract.ext ? '中介層登錄' : a.policy_days + ' 天'}・${termsOf(a).length} 項規範</dd><dt>${g('憑證')}</dt><dd>${a.own ? '—' : credOk(a) ? '<span class="okt">✓ 本組織符合</span>' : '<span class="badt">✗ 憑證不足</span>'}</dd></dl>
        <div class="acts">${a.own ? `<span class="tag ok">本組織發布</span><span class="spacer"></span><a class="btn ghost sm" href="#/assets">到我的資料管理</a>` : on ? `<span class="tag ok">契約 ${esc(c.no)} 生效中</span><span class="spacer"></span><button class="btn" data-fetch="${c.id}">取得資料</button>`
          : pend ? `<span class="tag warn">協商中，等待對方核准</span><span class="spacer"></span><a class="btn ghost sm" href="#/contracts">查看契約</a>`
          : `<span class="spacer"></span><button class="btn" data-neg="${a.id}" ${credOk(a) ? '' : 'disabled'}>協商契約</button>`}</div></article>`}`; }).join('')}</div>`
      : `<div class="card empty">${d.cat.length ? '沒有符合的資料集。' : '目前還沒有任何參與者發布資料。'}</div>`}`);
  const kwi = $('#kw'); kwi.onkeydown = (e) => { if (e.key === 'Enter') location.hash = `#/catalog?q=${encodeURIComponent(kwi.value)}${pf ? '&p=' + pf : ''}`; };
  $('#main').querySelectorAll('[data-neg]').forEach((b) => (b.onclick = () => importWizard(Number(b.dataset.neg))));
  $('#main').querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openData(Number(b.dataset.open))));
  $('#main').querySelectorAll('[data-fetch]').forEach((b) => (b.onclick = () => streamChooser(b.dataset.fetch)));
}
// 開放資料：直接向公開 API 取得，不經契約協商、DSP 與 EDR
const OCOL = { TrainNo: '車次', TrainType: '車種', Direction: '方向', From: '起站', To: '迄站', DailyFlag: '行駛', BikeFlag: '自行車', WheelchairFlag: '輪椅席', Note: '備註', UpdateTime: '更新時間' };
async function openData(id, train = '') {
  const m = modal(`<div class="xlcol"><h2>直接取用開放資料</h2><p class="muted">開放資料不需要契約，連接器直接呼叫資料來源的公開 API，不經過協商與交換權杖。</p>
    <div class="row" style="gap:8px;margin:12px 0"><input id="otr" value="${esc(train)}" placeholder="車次（例如 1006），留空查全部" style="flex:1;padding:8px 10px;border:1px solid var(--line);border-radius:8px;font:inherit"><button class="btn" id="oq">查詢</button></div>
    <div id="ob" class="xlbody"><div class="muted">讀取中…</div></div>
    <div class="acts"><a class="btn ghost" id="odl" href="#">下載 JSON</a><button class="btn" id="cx">關閉</button></div></div>`, true);
  m.classList.add('xl');
  $('#cx', m).onclick = closeModal;
  const go = async () => {
    const t = $('#otr', m).value.trim(), q = t ? `?train=${encodeURIComponent(t)}` : '';
    $('#odl', m).href = `${BASE}/api/open/${id}${q ? q + '&' : '?'}download=1`;
    $('#ob', m).innerHTML = '<div class="muted">向 TDX 取得資料中…</div>';
    try {
      const r = await api(`/api/open/${id}${q}`);
      const cols = r.rows.length ? Object.keys(r.rows[0]) : [];
      $('#ob', m).innerHTML = `<div style="margin-bottom:10px"><b>${esc(r.title)}</b>・${esc(r.provider)}<div class="mono faint" style="word-break:break-all">GET ${esc(r.url)}</div>${r.key ? (r.key.own ? `<div class="keyok">🔑 使用本單位的 TDX 會員金鑰（Client ID ${esc(r.key.id_mask || '')}）。金鑰加密保存在本單位連接器，畫面與中介層都看不到。</div>` : `<div class="keywarn">🔑 本單位尚未設定 TDX 會員金鑰，目前使用<b>測試環境的示範金鑰</b>。開放資料也需要會員金鑰；正式環境請由組織管理員到「成員 → 外部平臺金鑰」設定本單位的金鑰。</div>`) : ''}${r.usage ? `<div class="faint" style="font-size:12.5px">台鐵時刻屬靜態資料，每天只向 TDX 取一次（資料時間 ${esc(fmtTime(r.fetched_at))}）。${r.key && r.key.own ? '本單位金鑰' : '示範金鑰'}本月已呼叫 TDX ${r.usage.calls} 次、約 ${(r.usage.bytes / 1048576).toFixed(1)} MB，約占基礎會員免費額度 ${r.usage.pct}%。</div>` : ''}<div class="muted">共 ${r.total} 筆${r.total > r.rows.length ? `，下方顯示前 ${r.rows.length} 筆` : ''}・${new Date(r.fetched_at).toLocaleString('zh-TW', { hour12: false })} 取得</div></div>
        ${r.rows.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr>${cols.map((c) => `<th>${esc(OCOL[c] || c)}</th>`).join('')}</tr></thead><tbody>${r.rows.map((x) => `<tr>${cols.map((c) => `<td>${esc(x[c] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="card empty">查無資料，請確認車次號碼。</div>'}`;
    } catch (e) { $('#ob', m).innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
  };
  $('#oq', m).onclick = go; $('#otr', m).onkeydown = (e) => { if (e.key === 'Enter') go(); };
  go();
}
async function xFetch(cid, btn) {
  if (btn) btn.disabled = true;
  try { const r = await api(`/api/contracts/${cid}/fetch`, { body: {} }); txDetail(r.id); }
  catch (e) { toast(e.message); if (btn) btn.disabled = false; }
}

async function xAssets() {
  const tab = qp('tab') || 'mine';
  const d = await xLoad();
  const ds = await api('/api/datasets');
  const used = (a) => d.tx.filter((t) => t.as === 'provider' && t.title === a.title).length;
  shell2('assets', `<div class="ph"><h1>發布</h1>${edc(tab === 'mine' ? 'Assets・Policy／Contract Definitions' : 'Transfer Process（已收到）')}</div>
    ${tabsHtml([['mine', '我提供的資料集', d.as.length], ['received', '我取得的資料', ds.length]], tab)}
    ${tab === 'mine' ? `${xHint(`選擇本地檔案，瀏覽器會讀出資料說明，原檔只存在本單位連接器，不會送到中介層。確認後按「發布」，${g('資料目錄')}只記錄${g('詮釋資料')}與${g('契約條件')}，資料不會集中到${g('中介層')}。`)}
      ${dropzoneHtml()}
      <div class="bar"><span class="muted">共 ${d.as.length} 筆・已發布 ${d.as.filter((a) => a.status === 'published').length} 筆</span><span class="spacer"></span><button class="btn ghost sm" id="new">＋ 連接 API 來源</button></div>
      ${d.as.length ? `<div class="tblwrap"><table class="tbl2 click"><thead><tr><th>名稱</th><th>${g('契約條件')}</th><th>生效契約</th><th>被取用</th><th>狀態</th></tr></thead><tbody>
      ${d.as.map((a) => `<tr data-go="#/dataset?id=${a.id}"><td><b>${esc(a.title)}</b><div class="sub">${esc(a.summary || '')}</div></td><td><small>${credsOf(a).length} 張憑證・${a.source === 'tcc' ? '中介層登錄' : a.policy_days + ' 天'}・${termsOf(a).length} 項規範</small></td><td>${a.contracts}${a.pending ? ` <span class="tag warn">待核准 ${a.pending}</span>` : ''}</td><td>${used(a)}</td><td>${pubTag(a)}</td></tr>`).join('')}</tbody></table></div>` : ''}`
    : `${xHint(`依${g('契約')}從其他參與者傳輸到本機的資料，存在本組織連接器的${g('本機資料夾')}。點一列可預覽、下載。`)}
      ${ds.length ? `<div class="tblwrap"><table class="tbl2 click"><thead><tr><th>名稱</th><th>來源</th><th>${g('契約')}</th><th>檔案</th><th>最近取得</th></tr></thead><tbody>
      ${ds.map((x) => `<tr data-go="#/data?c=${x.cid}"><td><b>${esc(x.title)}</b><div class="sub">${esc(x.summary || '')}</div></td><td>${esc(x.provider)}</td><td class="mono">${esc(x.no)} ${tag(x.status)}</td><td>${x.files}</td><td>${time(x.last)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty">還沒有取得的資料。到「目錄」協商契約，生效後按「取得資料」。<div style="margin-top:12px"><a class="btn" href="#/catalog">前往資料目錄</a></div></div>'}`}`);
  bindTabs((k) => (location.hash = '#/assets?tab=' + k));
  const nb = $('#new'); if (nb) nb.onclick = publishWizard;
  bindDrop(ingestFile);
  $('#main').querySelectorAll('[data-go]').forEach((r) => (r.onclick = () => (location.hash = r.dataset.go)));
}

async function xContracts() {
  if (AGR === null) AGR = await api('/api/agreement-ready').then((r) => r.ok).catch(() => false);
  const d = await xLoad();
  const pin = d.cs.filter((c) => c.as === 'provider' && c.status === 'pending'), rest = d.cs.filter((c) => !(c.as === 'provider' && c.status === 'pending'));
  // 資料提供者把使用條件改版：既有契約照原條件有效，資料使用者可以改簽（成立新契約、舊契約退役）
  const stale = d.cs.filter((c) => c.as === 'consumer' && c.status === 'active' && (c.version || 1) < (c.asset_version || 1));
  shell2('contracts', `<div class="ph"><h1>契約</h1>${edc('Contract Negotiation・Contract Agreement')}</div>
    ${xHint(`連接器之間依 ${g('DSP')} 協商：資料使用者出示${g('憑證')}並接受${g('契約條件')}，資料提供者核准後契約成立。契約生效期間，資料使用者隨時可以按「取得資料」（單次或持續）。`)}
    ${stale.map((c) => `<div class="banner"><span class="tag warn">條件更新</span><b>「${esc(c.title)}」已更新為第 ${c.asset_version} 版條件</b><span class="muted">契約 ${esc(c.no)} 仍依第 ${c.version || 1} 版有效至 ${date(c.expires_at)}${c.renew_due ? `；<b class="badt">資料提供者要求 ${date(c.renew_due)} 前改簽，逾期契約退役</b>` : '；可以改簽，也可以照原條件用到期滿'}</span><span class="spacer"></span>${AGR ? `<a class="btn ghost sm" href="${BASE}/api/assets/${c.asset_id}/agreement-preview" target="_blank" rel="noopener">檢視新條件</a>` : ''}${c.renewing ? '<span class="tag warn"><i></i>已送出改簽，等待資料提供者確認</span>' : `<button class="btn sm" data-renew="${c.id}" data-cno="${esc(c.no)}" data-v="${c.asset_version}">改簽為第 ${c.asset_version} 版</button>`}</div>`).join('')}
    ${pin.length ? `<h2 class="h2">待我核准 <span class="faint">${pin.length} 件</span></h2>${pin.map((c) => `<div class="card req"><dl class="kv2"><dt>申請者</dt><dd><b>${esc(c.consumer)}</b>${c.renew_of ? ` <span class="tag warn">改簽</span><div class="sub">接受第 ${c.version} 版條件，核准後取代 ${esc(c.renew_of_no)}，舊契約退役</div>` : ''}</dd><dt>申請資料</dt><dd>${esc(c.title)}</dd><dt>出示的${g('憑證')}</dt><dd><span class="mono okt">✓ MembershipCredential</span>（已由中介層驗證）</dd><dt>用途</dt><dd>${esc(c.purpose)}</dd><dt>${g('授權效期')}</dt><dd>${c.policy_days} 天</dd>${verHtml(c)}${noteHtml(c)}<dt>申請時間</dt><dd>${time(c.created_at)}</dd></dl>
      <div class="acts"><button class="btn ghost" data-no="${c.id}">婉拒</button><button class="btn" data-ok="${c.id}">核准，契約成立</button></div></div>`).join('')}<h2 class="h2" style="margin-top:28px">全部契約</h2>` : ''}
    ${rest.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr><th>${g('契約')}</th><th>方向</th><th>資料集</th><th>對象</th><th>狀態</th><th>有效至</th><th>最近傳輸</th><th></th></tr></thead><tbody>
      ${rest.map((c) => `<tr><td class="mono">${esc(c.no)}</td><td>${dirTag(c.as)}</td><td>${esc(c.title)}</td><td>${esc(peerOf(c))}</td><td>${tag(c.status)}${c.status === 'rejected' && c.reason ? `<div class="sub">${c.reason_code && RJ[c.reason_code] ? `<b>${RJ[c.reason_code][0]}</b>・` : ''}理由：${esc(c.reason)}</div>${c.as === 'consumer' && ['TERMS', 'PURPOSE', 'OTHER', undefined, null].includes(c.reason_code) ? `<button class="btn ghost sm" data-reapply="${c.asset_id}" style="margin-top:6px">調整後重新申請</button>` : ''}` : ''}${c.note && c.status === 'pending' ? '<div class="sub">附協商意見</div>' : ''}</td><td>${['superseded', 'retired'].includes(c.status) && c.ended_at ? `<span class="faint">${date(c.ended_at)} 結束</span>` : date(c.expires_at)}</td><td>${c.last ? `${time(c.last.finished_at)} ${c.last.audit === 'MATCHED' ? '<span class="okt">✔</span>' : ''}` : '—'}</td>
        <td class="nowrap">${c.as === 'consumer' && c.status === 'active' ? `<button class="btn sm" data-fetch="${c.id}">取得資料</button> ` : ''}${AGR && ['active', 'expired', 'terminated', 'superseded', 'retired'].includes(c.status) ? `<a class="btn ghost sm" href="${BASE}/api/contracts/${c.id}/agreement.html" target="_blank" rel="noopener" title="依本契約簽署時的條件自動填好的資料共享協議；開啟後可另存成 PDF，頁面帶有下載者、時間浮水印與雜湊值">下載協議（PDF）</a> ` : ''}${c.as === 'consumer' && c.status === 'pending' ? `<button class="btn ghost sm" data-cancel="${c.id}">撤回</button>` : ''}${c.status === 'active' && !c.ext_id ? `<button class="btn danger sm" data-end="${c.id}" data-cno="${esc(c.no)}">終止</button>` : c.ext_id ? '<small class="faint">中介層管理</small>' : ''}</td></tr>`).join('')}</tbody></table></div>`
      : pin.length ? '' : '<div class="card empty">還沒有契約。到「目錄」找一份資料，按「協商契約」。<div style="margin-top:12px"><a class="btn" href="#/catalog">前往資料目錄</a></div></div>'}`);
  const M = $('#main');
  M.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = async () => { await api(`/api/contracts/${b.dataset.ok}/approve`, { body: {} }); toast('已核准，契約成立'); route(); }));
  M.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => rejectDlg(b.dataset.no)));
  M.querySelectorAll('[data-reapply]').forEach((b) => (b.onclick = () => importWizard(Number(b.dataset.reapply))));
  M.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = async () => { await api(`/api/contracts/${b.dataset.cancel}/cancel`, { body: {} }); toast('已撤回'); route(); }));
  M.querySelectorAll('[data-fetch]').forEach((b) => (b.onclick = () => streamChooser(b.dataset.fetch)));
  M.querySelectorAll('[data-renew]').forEach((b) => (b.onclick = () => {
    const m = modal(`<h2>改簽為第 ${b.dataset.v} 版條件？</h2><p>改簽會成立一份<b>新契約</b>（新的契約編號與協議指紋），不會修改舊契約的內容。</p>
      <ul class="muted" style="line-height:1.8;margin:8px 0 0 20px"><li>資料提供者確認後，新契約生效，舊契約 ${esc(b.dataset.cno)} 退役</li><li>在那之前，舊契約照原條件繼續有效，取得資料不受影響</li></ul>
      <div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn" id="go">送出改簽</button></div>`);
    $('#cx', m).onclick = closeModal;
    $('#go', m).onclick = async () => { try { await api(`/api/contracts/${b.dataset.renew}/renew`, { body: {} }); closeModal(); toast('已送出改簽，等待資料提供者確認'); route(); } catch (e) { toast(e.message); } };
  }));
  M.querySelectorAll('[data-end]').forEach((b) => (b.onclick = () => {
    const m = modal(`<h2>終止契約 ${esc(b.dataset.cno)}？</h2><p>終止後，之後的傳輸會被中介層拒絕（HTTP 403）。</p><div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn danger" id="go">終止契約</button></div>`);
    $('#cx', m).onclick = closeModal; $('#go', m).onclick = async () => { await api(`/api/contracts/${b.dataset.end}/terminate`, { body: {} }); closeModal(); toast('契約已終止'); route(); };
  }));
  const sig = JSON.stringify(d.cs.map((c) => [c.id, c.status]));
  timers.push(setInterval(async () => { if (!$('#modal').hidden) return; const c2 = await api('/api/contracts'); if (JSON.stringify(c2.map((c) => [c.id, c.status])) !== sig) route(); }, 3000));
}

const XSTEPS = ['確認契約', 'DSP 協商', '取得 EDR', '點對點傳輸', '指紋稽核'];
async function xTransfers() {
  const d = await xLoad();
  const sts = await api('/api/streams');
  const run = d.tx.filter((t) => t.status === 'running').length;
  shell2('transfers', `<div class="ph"><h1>傳輸</h1>${edc('Transfer Process・EDR')}</div>
    ${xHint(`每一筆傳輸都由兩個${g('連接器')}自動完成：向${g('中介層')}確認契約 → ${g('DSP')} 協商 → 發給一次性${g('EDR')} → ${g('點對點')}傳送資料 → 雙方回報${g('資料授權紀錄')}由中介層稽核。點一列看每一步。`)}
    <h2 class="h2">持續傳輸 <span class="faint" id="stn">${sts.filter((x) => x.status === 'started').length} 個進行中</span> ${edc('非有限資料・EDR 自動換新')}</h2>
    <div id="stlist">${sts.length ? sts.map(streamCard).join('') : `<div class="card empty">還沒有持續傳輸。即時 API（例如即時交通事件）可以在「契約」按「取得資料」→「持續傳輸」。</div>`}</div>
    <h2 class="h2" style="margin-top:28px">單次傳輸</h2>
    ${d.tx.length ? `<div class="tblwrap"><table class="tbl2 click"><thead><tr><th>傳輸編號</th><th>時間</th><th>方向</th><th>資料集</th><th>對象</th><th>進度</th><th>結果</th></tr></thead><tbody>
      ${d.tx.map((t) => `<tr data-tx="${t.id}"><td class="mono">${esc(t.no)}<div class="sub mono">${esc(t.contract_no)}</div></td><td class="nowrap">${time(t.started_at)}</td><td>${dirTag(t.as)}</td><td>${esc(t.title)}</td><td>${esc(peerOf(t))}</td>
        <td>${t.status === 'running' ? `<div class="prog"><i style="width:${Math.min(100, (t.step - 1) * 20 + 10)}%"></i></div><small class="muted">${XSTEPS[Math.min(4, t.step - 1)]}…</small>` : `<div class="pips">${XSTEPS.map((s2, i) => `<i class="${t.status === 'done' || (t.step > i + 1) ? 'on' : t.status !== 'running' && t.step === i + 1 ? 'x' : ''}" title="${s2}"></i>`).join('')}</div>`}</td>
        <td>${auditTag(t)}${t.status === 'done' ? `<div class="sub">${t.records ?? '—'} 筆・${fmtKB(t.bytes)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty">還沒有單次傳輸。契約生效後，在「目錄」或「契約」按「取得資料」。</div>'}`);
  $('#main').querySelectorAll('[data-tx]').forEach((r) => (r.onclick = () => txDetail(r.dataset.tx)));
  bindStreams($('#stlist'));
  if (sts.some((x) => x.status === 'started')) timers.push(setInterval(async () => { if (!$('#modal').hidden) return; const n = await api('/api/streams'); const el = $('#stlist'); if (!el) return; el.innerHTML = n.map(streamCard).join(''); bindStreams(el); $('#stn').textContent = `${n.filter((x) => x.status === 'started').length} 個進行中`; }, 2000));
  if (run) timers.push(setInterval(async () => { if (!$('#modal').hidden) return; const n = (await api('/api/transfers')).filter((t) => t.status === 'running').length; if (n !== run) route(); }, 2000));
}

// ---------- 成員管理（組織管理員） ----------
const PERM_TXT = { both: '提供＋取得', provide: '只能提供', consume: '只能取得' };
const permSel = (v, id) => `<select ${id ? `id="${id}"` : ''} class="permsel">${Object.entries(PERM_TXT).map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
function pwBox(title, username, pw) {
  const d = modal(`<h2>${esc(title)}</h2><p class="muted">密碼只顯示這一次，請交給本人，並請對方登入後到右上角頭像修改密碼。</p>
    <dl class="kv2"><dt>帳號</dt><dd class="mono">${esc(username)}</dd><dt>密碼</dt><dd class="mono"><b>${esc(pw)}</b></dd></dl>
    <div class="acts"><button class="btn ghost" id="cp">複製帳號密碼</button><button class="btn" id="ok">完成</button></div>`);
  d.querySelector('#cp').onclick = () => { navigator.clipboard.writeText(`帳號：${username}\n密碼：${pw}`); toast('已複製'); };
  d.querySelector('#ok').onclick = () => { closeModal(); route(); };
}
async function drawTdxKey() {
  const box = $('#tdxk'); if (!box) return;
  const k = await api('/api/org-keys/tdx');
  box.innerHTML = `<div class="row" style="gap:16px;align-items:flex-start"><div style="flex:1;min-width:260px"><b>TDX 運輸資料流通服務平臺</b>
      <p class="muted" style="margin:6px 0 0">開放資料也要用會員金鑰才能取用，額度依各單位的 TDX 會員方案計算。金鑰<b>只能寫入、不能讀出</b>：加密保存在本單位的連接器，只在本單位取用 TDX 資料時使用，畫面、${g('中介層')}與其他單位都看不到。</p>
      <p style="margin:10px 0 0">${k.set ? `<span class="tag opn">已設定</span> Client ID <span class="mono">${esc(k.id_mask)}</span>・${esc(k.updated_by || '')} 於 ${esc(fmtTime(k.updated_at))} 設定・本月已呼叫 ${k.usage.calls} 次（約占基礎會員額度 ${k.usage.pct}%）` : `<span class="tag">尚未設定</span> ${k.platform ? '目前取用 TDX 資料時使用測試環境的示範金鑰。' : '設定前無法取用 TDX 資料。'}`}</p></div>
    <div class="row" style="gap:8px">${k.set ? '<button class="btn ghost sm" id="kdel">刪除</button><button class="btn sm" id="kset">更換金鑰</button>' : '<button class="btn sm" id="kset">設定金鑰</button>'}</div></div>`;
  const set = $('#kset', box); if (set) set.onclick = () => {
    const d = modal(`<h2>設定本單位的 TDX 金鑰</h2><p class="muted">到 <a href="https://tdx.transportdata.tw" target="_blank" rel="noopener">TDX 會員中心</a> 的「資料服務 → API 金鑰」複製 Client ID 與 Client Secret 貼在下面。儲存前會先向 TDX 驗證；存好後只會顯示部分 Client ID，Secret 不會再出現。</p>
      <form id="kf" class="stack" autocomplete="off"><div class="field"><label for="kid">Client ID</label><input id="kid" required maxlength="200" autocomplete="off" spellcheck="false"></div>
      <div class="field"><label for="ksec">Client Secret</label><input id="ksec" type="password" required maxlength="200" autocomplete="new-password"></div>
      <div class="acts"><button type="button" class="btn ghost" id="no">取消</button><button class="btn" id="ok">驗證並儲存</button></div></form>`);
    $('#no', d).onclick = closeModal;
    $('#kf', d).onsubmit = async (e) => { e.preventDefault(); $('#ok', d).disabled = true; $('#ok', d).textContent = '向 TDX 驗證中…';
      try { await api('/api/org-keys/tdx', { method: 'PUT', body: { client_id: $('#kid', d).value, client_secret: $('#ksec', d).value } }); closeModal(); toast('已加密保存本單位的 TDX 金鑰'); drawTdxKey(); }
      catch (err) { $('#ok', d).disabled = false; $('#ok', d).textContent = '驗證並儲存'; toast(err.message); } };
  };
  const del = $('#kdel', box); if (del) del.onclick = async () => { try { await api('/api/org-keys/tdx', { method: 'DELETE' }); toast('已刪除本單位的 TDX 金鑰'); drawTdxKey(); } catch (e) { toast(e.message); } };
}
async function xMembers() {
  if (!me.orgAdmin) { location.hash = '#/home'; return; }
  const ms = await api('/api/members');
  const on = ms.filter((m) => m.active).length;
  const showOff = sessionStorage.getItem('members-show-off') === '1';
  const rows = showOff ? ms : ms.filter((m) => m.active);
  shell2('members', `<div class="ph"><h1>成員</h1></div>
    ${xHint(`${g('憑證')}發給組織，個人帳號由本組織的${g('組織管理員')}自己管理：新增同事、設定權限、停用離職人員。契約與傳輸都以組織名義進行，紀錄會寫明是哪位成員操作。`)}
    <div class="stats"><div class="stat"><b>${on}</b><span>使用中的成員</span></div><div class="stat"><b>${ms.filter((m) => m.org_admin && m.active).length}</b><span>組織管理員</span></div><div class="stat"><b>${ms.length - on}</b><span>已停用</span></div></div>
    <div class="bar"><label class="chk"><input type="checkbox" id="showoff" ${showOff ? 'checked' : ''}> 顯示已停用（${ms.length - on}）</label><span class="spacer"></span><button class="btn" id="add">＋ 新增成員</button></div>
    <div class="tblwrap"><table class="tbl2"><thead><tr><th>姓名</th><th>帳號</th><th>權限</th><th>身分</th><th>狀態</th><th>最後登入</th><th></th></tr></thead><tbody>
    ${rows.map((m) => `<tr data-id="${m.id}" class="${m.active ? '' : 'dim'}"><td>${esc(m.name)}${m.self ? ' <span class="tag">你</span>' : ''}</td><td class="mono">${esc(m.username)}</td>
      <td>${m.active ? permSel(m.perms) : esc(PERM_TXT[m.perms] || '')}</td>
      <td>${m.org_admin ? '<span class="tag shr">組織管理員</span>' : '成員'}</td>
      <td>${m.active ? '<span class="tag opn">使用中</span>' : '<span class="tag">已停用</span>'}</td>
      <td class="nowrap">${m.last_login ? time(m.last_login) : '尚未登入'}</td>
      <td class="nowrap">${m.active ? `<button class="btn ghost sm" data-a="reset">重設密碼</button>${m.self ? '' : ` <button class="btn ghost sm" data-a="${m.org_admin ? 'unadmin' : 'admin'}">${m.org_admin ? '取消管理員' : '設為管理員'}</button> <button class="btn ghost sm" data-a="disable">停用</button>`}` : '<button class="btn ghost sm" data-a="enable">恢復</button>'}</td></tr>`).join('')}
    </tbody></table></div>
    <h2 class="h2" style="margin-top:28px">外部平臺金鑰</h2>
    <div class="card keycard" id="tdxk"><div class="muted">讀取中…</div></div>`);
  drawTdxKey();
  const act = async (id, a, body) => api(`/api/members/${id}/${a}`, { method: 'POST', body: body || {} });
  $('#main').querySelectorAll('tr[data-id]').forEach((tr) => {
    const id = tr.dataset.id, m = ms.find((x) => String(x.id) === id);
    const sel = tr.querySelector('.permsel');
    if (sel) sel.onchange = async () => { try { await act(id, 'perms', { perms: sel.value }); toast(`已將 ${m.name} 改為「${PERM_TXT[sel.value]}」`); } catch (e) { toast(e.message); route(); } };
    tr.querySelectorAll('[data-a]').forEach((b) => (b.onclick = async () => {
      const a = b.dataset.a;
      try {
        if (a === 'reset') { const r = await act(id, 'reset'); return pwBox(`已重設 ${m.name} 的密碼`, m.username, r.password); }
        if (a === 'disable') { const d = modal(`<h2>停用 ${esc(m.name)}？</h2><p class="muted">停用後對方會立即登出、無法再登入；已簽的契約與紀錄都會保留。之後可以再恢復。</p><div class="acts"><button class="btn ghost" id="no">取消</button><button class="btn danger" id="yes">停用</button></div>`);
          d.querySelector('#no').onclick = closeModal; d.querySelector('#yes').onclick = async () => { await act(id, 'disable'); closeModal(); toast(`已停用 ${m.name}`); route(); }; return; }
        await act(id, a); toast('已更新'); route();
      } catch (e) { toast(e.message); }
    }));
  });
  $('#showoff').onchange = (e) => { sessionStorage.setItem('members-show-off', e.target.checked ? '1' : '0'); route(); };
  $('#add').onclick = () => {
    const d = modal(`<h2>新增成員</h2><form id="mf" class="stack">
      <div class="field"><label for="mn">姓名</label><input id="mn" name="name" required maxlength="40" placeholder="例如：王小明（資訊部）"></div>
      <div class="field"><label for="mu">帳號</label><input id="mu" name="username" required pattern="[a-z0-9._\\-]{3,30}" placeholder="例如 wang.xm"><span class="help">3–30 個英文小寫、數字或 . _ -；登入不分大小寫</span></div>
      <div class="field"><label for="np">權限</label>${permSel('both', 'np')}</div>
      <label class="chk"><input type="checkbox" name="org_admin"> 同時設為組織管理員</label>
      <div class="acts"><button type="button" class="btn ghost" id="no">取消</button><button class="btn">建立帳號</button></div></form>`);
    d.querySelector('#no').onclick = closeModal;
    d.querySelector('#mf').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      try { const r = await api('/api/members', { method: 'POST', body: { name: f.get('name'), username: f.get('username').trim().toLowerCase(), perms: $('#np', d).value, org_admin: !!f.get('org_admin') } });
        pwBox(`已建立 ${f.get('name')} 的帳號`, r.username, r.password); } catch (err) { toast(err.message); }
    };
  };
}

async function xAudit() {
  localStorage.setItem('seen-audit', '1');
  const d = await xLoad();
  const sts = await api('/api/streams');
  const tab = qp('tab') || 'once';
  const wins = sts.flatMap((s) => s.windows.map((w) => ({ ...w, s }))).sort((a, b) => b.win_end.localeCompare(a.win_end));
  const fin = d.tx.filter((t) => t.status !== 'running');
  const ok = fin.filter((t) => t.status === 'done' && t.audit === 'MATCHED').length, bad = fin.filter((t) => t.status === 'done' && t.audit !== 'MATCHED').length, den = fin.filter((t) => t.status !== 'done').length;
  if (tab === 'stream') return xAuditStream(sts, wins);
  shell2('audit', `<div class="ph"><h1>紀錄</h1>${edc('中介層交換紀錄與稽核')}</div>
    ${tabsHtml([['once', '單次傳輸', fin.length], ['stream', '持續傳輸（分時段）', wins.length]], 'once')}
    ${xHint(`每次傳輸結束，資料提供者與資料使用者的${g('連接器')}各自對收到／送出的資料算 SHA-256 ${g('資料授權紀錄')}回報${g('中介層')}；兩邊相同即${g('比對一致')}，代表資料沒有在途中被改動。被拒絕的傳輸（例如契約已終止）也會留下紀錄。`)}
    <div class="stats"><div class="stat"><b>${fin.length}</b><span>已結束的傳輸</span></div><div class="stat"><b class="okt">${ok}</b><span>比對一致</span></div><div class="stat"><b class="${bad ? 'badt' : ''}">${bad}</b><span>指紋不一致</span></div><div class="stat"><b>${den}</b><span>被拒絕或失敗</span></div></div>
    <div class="bar"><span class="spacer"></span><button class="btn ghost sm" id="csv" ${fin.length ? '' : 'disabled'}>匯出 CSV</button></div>
    ${fin.length ? `<div class="tblwrap"><table class="tbl2 click"><thead><tr><th>時間</th><th>傳輸／契約</th><th>資料集</th><th>資料提供者 → 資料使用者</th><th>筆數／大小</th>${SHOW_FEE ? '<th>費用</th>' : ''}<th>資料提供者指紋</th><th>資料使用者指紋</th><th>結果</th></tr></thead><tbody>
      ${fin.map((t) => `<tr data-tx="${t.id}"><td class="nowrap">${time(t.finished_at || t.started_at)}</td><td class="mono">${esc(t.no)}<div class="sub mono">${esc(t.contract_no)}</div></td><td>${esc(t.title)}</td><td>${esc(t.provider)} → ${esc(t.consumer)}</td><td>${t.records ?? '—'}<div class="sub">${t.bytes ? fmtKB(t.bytes) : ''}</div></td>${SHOW_FEE ? `<td class="nowrap">${t.fee?.charge ? `<b>NT$${t.fee.charge.toLocaleString('en-US')}</b>` : t.fee && t.fee.mode !== 'free' ? `<span class="sub">${t.fee.mode === 'per' ? '不計費（未通過稽核）' : esc(t.fee.text)}</span>` : '免費'}</td>` : ''}
        <td class="mono" title="${esc(t.sha_p || '')}">${t.sha_p ? esc(t.sha_p.slice(0, 12)) + '…' : '—'}</td><td class="mono" title="${esc(t.sha_c || '')}">${t.sha_c ? esc(t.sha_c.slice(0, 12)) + '…' : '—'}</td><td>${auditTag(t)}${t.status !== 'done' && t.message ? `<div class="sub">${esc(t.message)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty">還沒有稽核紀錄。完成一次傳輸後，這裡就會出現比對結果。</div>'}`);
  $('#main').querySelectorAll('[data-tx]').forEach((r) => (r.onclick = () => txDetail(r.dataset.tx)));
  bindTabs((k) => (location.hash = '#/audit?tab=' + k));
  const cb = $('#csv'); if (cb) cb.onclick = () => {
    const rows = [['時間', '傳輸', '契約', '資料集', '資料提供者', '資料使用者', '筆數', 'bytes', '資料提供者SHA-256', '資料使用者SHA-256', '結果', '說明', '費用條件', '應付費用'],
      ...fin.map((t) => [t.finished_at || t.started_at, t.no, t.contract_no, t.title, t.provider, t.consumer, t.records ?? '', t.bytes ?? '', t.sha_p || '', t.sha_c || '', t.status === 'done' ? t.audit : t.status, t.message || '', t.fee?.text || '免費', t.fee?.charge || 0])];
    if (!SHOW_FEE) rows.forEach((r) => r.splice(12, 2));
    const csv = '﻿' + rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  };
}

function xAuditStream(sts, wins) {
  const ok = wins.filter((w) => w.audit === 'MATCHED').length;
  shell2('audit', `<div class="ph"><h1>紀錄</h1>${edc('中介層交換紀錄與稽核')}</div>
    ${tabsHtml([['once', '單次傳輸'], ['stream', '持續傳輸（分時段）', wins.length]], 'stream')}
    ${xHint(`即時 API 每幾秒就取用一次，逐筆比對沒有意義。持續傳輸改成<b>每段時間彙整一次</b>：雙方${g('連接器')}把這段時間每次取用的${g('資料授權紀錄')}依序串接，算出一個時段總指紋回報${g('中介層')}；兩邊一致就代表這段時間的每一次都沒有被改動。`)}
    <div class="stats"><div class="stat"><b>${sts.length}</b><span>持續傳輸</span></div><div class="stat"><b>${wins.length}</b><span>已彙整的時段</span></div><div class="stat"><b class="okt">${ok}</b><span>比對一致</span></div><div class="stat"><b class="${wins.length - ok ? 'badt' : ''}">${wins.length - ok}</b><span>不一致</span></div></div>
    <div class="bar"><span class="spacer"></span><button class="btn ghost sm" id="csv2" ${wins.length ? '' : 'disabled'}>匯出 CSV</button></div>
    ${wins.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr><th>時段</th><th>持續傳輸／契約</th><th>資料集</th><th>資料提供者 → 資料使用者</th><th>取用次數</th><th>筆數／大小</th><th>資料提供者時段指紋</th><th>資料使用者時段指紋</th><th>結果</th></tr></thead><tbody>
      ${wins.slice(0, 200).map((w) => `<tr><td class="nowrap">${time(w.win_start.replace('T', ' ').slice(0, 19))}<div class="sub">～ ${time(w.win_end.replace('T', ' ').slice(0, 19)).split(' ').pop()}</div></td><td class="mono">${esc(w.s.no)}<div class="sub mono">${esc(w.s.contract_no)}</div></td><td>${esc(w.s.title)}</td><td>${esc(w.s.provider)} → ${esc(w.s.consumer)}</td><td>${w.calls}</td><td>${w.records}<div class="sub">${fmtKB(w.bytes)}</div></td>
        <td class="mono" title="${esc(w.digest_p)}">${esc((w.digest_p || '').slice(0, 12))}…</td><td class="mono" title="${esc(w.digest_c)}">${esc((w.digest_c || '').slice(0, 12))}…</td><td>${w.audit === 'MATCHED' ? '<span class="tag ok">比對一致 ✔</span>' : '<span class="tag bad">指紋不一致</span>'}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty">還沒有持續傳輸的稽核時段。開始一個持續傳輸，第一個時段結束後這裡就會出現。</div>'}`);
  bindTabs((k) => (location.hash = '#/audit?tab=' + k));
  const cb = $('#csv2'); if (cb) cb.onclick = () => {
    const rows = [['時段起', '時段迄', '持續傳輸', '契約', '資料集', '資料提供者', '資料使用者', '取用次數', '筆數', 'bytes', '資料提供者時段指紋', '資料使用者時段指紋', '結果'],
      ...wins.map((w) => [w.win_start, w.win_end, w.s.no, w.s.contract_no, w.s.title, w.s.provider, w.s.consumer, w.calls, w.records, w.bytes, w.digest_p, w.digest_c, w.audit])];
    const csv = '\ufeff' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `stream-audit-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  };
  if (sts.some((x) => x.status === 'started')) timers.push(setInterval(async () => { if (!$('#modal').hidden) return; const n = await api('/api/streams'); if (n.reduce((a, x) => a + x.windows.length, 0) !== wins.length) route(); }, 5000));
}

// ---------- 持續傳輸（即時 API）介面 ----------
const ST_TAG = { started: '<span class="tag ok live"><i></i>持續傳輸中</span>', suspended: '<span class="tag warn">已暫停</span>', terminated: '<span class="tag">已終止</span>' };
const ago = (s) => { if (!s) return '—'; const d = (Date.now() - Date.parse(s.replace(' ', 'T') + (s.includes('Z') ? '' : 'Z'))) / 1000; return d < 5 ? '剛剛' : d < 60 ? `${Math.round(d)} 秒前` : d < 3600 ? `${Math.round(d / 60)} 分鐘前` : time(s); };
const fmtIv = (s) => s >= 60 ? `每 ${Math.round(s / 60)} 分鐘` : `每 ${s} 秒`;
function spark(ws) {
  const w = ws.slice(0, 20).reverse(); if (!w.length) return '<span class="faint" style="font-size:12.5px">第一個時段結束後顯示</span>';
  const mx = Math.max(...w.map((x) => x.records || 0), 1);
  return `<svg class="spark" viewBox="0 0 160 28" preserveAspectRatio="xMaxYMid meet" aria-label="各時段筆數">${w.map((x, i) => { const h = Math.max(2, (x.records || 0) / mx * 26); return `<rect x="${(20 - w.length + i) * 8 + 1}" y="${28 - h}" width="6" height="${h}" rx="1.5" fill="${x.audit === 'MATCHED' ? '#10B981' : '#EF4444'}"><title>${time(x.win_end.replace('T', ' ').slice(0, 19))}：${x.calls} 次・${x.records} 筆・${x.audit === 'MATCHED' ? '比對一致' : '不一致'}</title></rect>`; }).join('')}</svg>`;
}
function streamCard(s) {
  return `<article class="card stc ${s.status}" data-st="${s.id}"><div class="row" style="gap:8px;flex-wrap:wrap"><b class="mono">${esc(s.no)}</b>${ST_TAG[s.status] || ''}${dirTag(s.as)}<span class="muted">${esc(s.title)}・${esc(peerOf(s))}・契約 <span class="mono">${esc(s.contract_no)}</span></span><span class="spacer"></span>
    ${s.as === 'consumer' && s.calls ? `<button class="btn ghost sm" data-stlatest="${s.id}">看最新資料</button>` : ''}
    ${s.status === 'started' ? `<button class="btn ghost sm" data-stact="suspend" data-id="${s.id}">暫停</button>` : ''}${s.status === 'suspended' ? `<button class="btn sm" data-stact="resume" data-id="${s.id}">恢復</button>` : ''}${s.status !== 'terminated' ? `<button class="btn danger sm" data-stact="terminate" data-id="${s.id}">終止</button>` : ''}</div>
    <div class="stgrid">
      <div><small>取用</small><b>${s.calls}</b><span>次・${fmtIv(s.interval_s)}</span></div>
      <div><small>累計</small><b>${s.records.toLocaleString()}</b><span>筆・${fmtKB(s.bytes)}</span></div>
      <div><small>最近更新</small><b>${ago(s.last_at)}</b><span>${s.last_n ?? '—'} 筆${s.live ? '・真實資料' : '・示範資料'}</span></div>
      <div><small>${g('EDR', '存取權杖')}</small><b>${s.token_left != null ? s.token_left + ' 秒' : '—'}</b><span>${s.status === 'started' ? `到期前自動換新・已換 ${Math.max(0, s.token_n - 1)} 次` : '暫停或終止時失效'}</span></div>
      <div><small>${g('稽核')}（每 ${s.win_s >= 60 ? s.win_s / 60 + ' 分鐘' : s.win_s + ' 秒'}彙整）</small><div>${spark(s.windows)}</div><span>${s.windows.length} 個時段・${s.windows.filter((w) => w.audit === 'MATCHED').length} 個比對一致${s.w_calls ? `・本時段已 ${s.w_calls} 次` : ''}</span></div>
    </div>${s.message ? `<div class="stmsg">${esc(s.message)}</div>` : ''}</article>`;
}
function bindStreams(root) {
  root.querySelectorAll('[data-stact]').forEach((b) => (b.onclick = async () => {
    const a = b.dataset.stact;
    if (a === 'terminate') {
      const m = modal(`<h2>終止持續傳輸？</h2><p>終止後存取權杖立刻失效，資料使用者不能再取用。契約本身仍有效，之後可以重新開始一次持續傳輸。</p><div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn danger" id="go">終止</button></div>`);
      $('#cx', m).onclick = closeModal; $('#go', m).onclick = async () => { await api(`/api/streams/${b.dataset.id}/terminate`, { body: {} }); closeModal(); toast('已終止'); route(); };
      return;
    }
    try { await api(`/api/streams/${b.dataset.id}/${a}`, { body: {} }); toast(a === 'suspend' ? '已暫停，存取權杖失效' : '已恢復，重新取得存取權杖'); route(); } catch (e) { toast(e.message); }
  }));
  root.querySelectorAll('[data-stlatest]').forEach((b) => (b.onclick = async () => {
    const p = await api(`/api/streams/${b.dataset.stlatest}/latest`);
    const d = modal(`<h2>最新一次取得的資料</h2><p class="muted">${p.count} 筆・更新於 ${ago(p.at)}。持續傳輸會覆寫本機的最新快照，歷次的筆數與指紋記在稽核紀錄。</p>${dataTable(p.rows, 20)}<div class="acts"><button class="btn" id="cx">關閉</button></div>`, true);
    d.classList.add('xl'); $('#cx', d).onclick = closeModal;
  }));
}
async function xStartStream(cid, btn) {
  if (btn) btn.disabled = true;
  try { await api(`/api/contracts/${cid}/stream`, { body: {} }); toast('已開始持續傳輸'); location.hash = '#/transfers'; route(); }
  catch (e) { toast(e.message); if (btn) btn.disabled = false; }
}
function streamChooser(cid) {
  const m = modal(`<h2>要怎麼取得這份資料？</h2>
    <div class="choose"><button class="chz" id="one"><b>↓ 單次傳輸</b><small>取一次、存成一個檔案，傳輸結束就比對指紋結案。適合檔案或不常變動的資料。</small><span class="edc">DSP 有限資料（finite）</span></button>
    <button class="chz" id="many"><b>⟳ 持續傳輸</b><small>契約有效期間持續取用即時 API，權杖到期前自動換新；可隨時暫停、恢復、終止，稽核每段時間彙整一次。</small><span class="edc">DSP 非有限資料（non-finite）</span></button></div>
    <div class="acts"><button class="btn ghost" id="cx">取消</button></div>`);
  $('#cx', m).onclick = closeModal;
  $('#one', m).onclick = () => { closeModal(); xFetch(cid); };
  $('#many', m).onclick = () => { closeModal(); xStartStream(cid); };
}

// ---------- 啟動 ----------
async function boot() {
  try { SITE = await api('/api/site'); } catch { /* 預設 */ }
  if (SITE.site === 'connector') document.title = '交通資料空間｜雲端連接器';
  else if (SITE.site === 'intermediary') document.title = '交通資料空間｜中介層營運台';
  else if (SITE_INFO[SITE.site]) document.title = `${SITE_INFO[SITE.site].org}｜${SITE_INFO[SITE.site].title}`;
  try { me = await api('/api/me'); setHeld(); } catch { me = null; }
  if (!me) return renderLogin();
  if (!location.hash || location.hash === '#/') location.hash = me.role === 'operator' || me.role === 'participant' ? '#/home' : '#/exchange';
  route();
}
boot();

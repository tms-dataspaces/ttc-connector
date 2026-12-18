// 中介層營運台（/intermediary/）：由資料空間管理機構營運；只看詮釋資料、契約登錄與指紋，不經手資料本身
// 沿用連接器（app.js）的外框、元件與樣式；共用同一個資料庫，所以和連接器天然互通
// 依中介層四大模組（與技術總監的中介層一致）：① 契約與政策 ② 交換紀錄與稽核 ③ 資料目錄 ④ 參與者管理
const IX_NAV = [['home', '總覽'], ['catalog', '目錄'], ['contracts', '契約'], ['audit', '紀錄'], ['members', '參與者管理']];
const IX_SUB = { contracts: [['contracts', '契約與政策'], ['rulebook', '規則手冊']], members: [['members', '參與者與入會'], ['creds', '會員憑證'], ['accounts', '營運帳號']] };
const IX_GROUP = { creds: 'members', accounts: 'members', rulebook: 'contracts' };
const IX_KIND = { ...KIND, credential: '憑證' };
const CHECK = { checked: ['ok', '已核對'], pending: ['warn', '待核對'], mismatch: ['bad', '不一致'], denied: ['', '拒絕或失敗'] };
const checkTag = (k) => { const [c, t] = CHECK[k] || ['', k]; return `<span class="tag ${c}"><i></i>${t}</span>`; };
const CRED_ST = { valid: ['ok', '有效'], suspended: ['warn', '暫停'], revoked: ['bad', '已撤銷'], expired: ['', '已到期'] };
const credTag = (c) => { if (!c) return '<span class="tag bad">沒有憑證</span>'; const k = c.status === 'valid' && !c.valid ? 'expired' : c.status; const [cl, t] = CRED_ST[k] || ['', k]; return `<span class="tag ${cl}"><i></i>${t}</span>`; };
const ixHint = (t) => `<div class="hint"><span class="hi">i</span><span>${t}</span></div>`;

function ixShell(page, inner) {
  document.body.className = 'operator v2 ix';
  app.innerHTML = `
  <header class="top2">
    ${waveBand()}
    <a class="brand2" href="#/home"><span class="hexlogo"><img src="${BASE}/ix-icon.png" alt="" width="34" height="34"></span><span class="bt"><b>交通資料空間<i class="pbadge" title="測試版：用來體驗資料空間流程，不是定版功能">Prototype</i></b><small>DATA SPACE INTERMEDIARY</small></span></a>
    <span class="sep"></span>
    <button class="orgblk" id="orgb" title="管理機構與中介層的關係"><span class="orgname">中介層營運台</span><span class="orgdid mono">由資料空間管理機構營運</span></button>
    <span class="spacer"></span>
    <nav class="tnav" aria-label="主選單">${IX_NAV.map(([k, t]) => `<a href="#/${k}" class="${(IX_GROUP[page] || page) === k ? 'on' : ''}">${t}${k === 'members' && ixShell.apps ? `<span class="badge">${ixShell.apps}</span>` : ''}${k === 'catalog' ? `<span id="catb">${catBadge()}</span>` : ''}</a>`).join('')}</nav>
    <button class="avatar" id="acct" title="${esc(me.name)}（${esc(me.username)}）">${esc(me.username.slice(0, 2).toUpperCase())}</button>
    <button class="iconbtn" id="logout" aria-label="登出" title="登出">${ICON.out}</button>
  </header>
  <main class="main2" id="main">${IX_SUB[IX_GROUP[page] || page] ? `<nav class="chips ixsub" aria-label="子選單">${IX_SUB[IX_GROUP[page] || page].map(([k, t]) => `<a class="chip ${page === k ? 'on' : ''}" href="#/${k}">${t}</a>`).join('')}</nav>` : ''}${inner}</main>`;
  $('#logout').onclick = async () => { await api('/api/logout', { body: {} }).catch(() => {}); me = null; location.hash = ''; renderLogin(); };
  $('#acct').onclick = accountDialog;
  $('#orgb').onclick = () => { location.hash = '#/rulebook'; };
  timers.push(setInterval(async () => { const n = (ixShell.fresh || []).length; await ixRecent(); if (page === 'catalog') return; if ((ixShell.fresh || []).length !== n) { const b = $('#catb'); if (b) b.innerHTML = catBadge(); if (page === 'home') route(); } }, 8000));
}
const CAT_SEEN = 'ix-cat-seen';
// 目錄通知：和營運者上次看目錄的時間比較，之後發布的算「新」
const ixRecent = async () => {
  const r = await api('/api/ix/catalog-recent').catch(() => []);
  let seen = localStorage.getItem(CAT_SEEN);
  if (seen === null) { seen = r[0]?.published_at || ''; localStorage.setItem(CAT_SEEN, seen); }
  ixShell.fresh = r.filter((a) => a.published_at > seen);
};
const catBadge = () => (ixShell.fresh || []).length ? `<span class="badge">${ixShell.fresh.length}</span>` : '';
const ixBadge = async () => { await ixRecent(); try { ixShell.apps = (await api('/api/ix/applications')).filter((a) => a.status === 'pending').length; } catch { ixShell.apps = 0; } };
const ledgerRows = (rows) => rows.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr><th>時間</th><th>類別</th><th>組織</th><th>內容</th><th>編號</th></tr></thead><tbody>
  ${rows.map((l) => `<tr><td class="nowrap">${time(l.ts)}</td><td><span class="tag ${l.kind === 'deny' || l.kind === 'terminate' ? 'bad' : l.kind === 'credential' ? 'warn' : 'a'}">${esc(IX_KIND[l.kind] || l.kind)}</span></td><td class="nowrap">${esc(l.org || '—')}</td><td>${esc(l.text)}</td><td class="mono nowrap">${esc(l.ref || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">還沒有紀錄。</div>';

// ---------- 總覽 ----------
async function ixHome() {
  const o = await api('/api/ix/overview'); ixShell.apps = o.stats.apps; await ixRecent();
  const fr = ixShell.fresh || [];
  const s = o.stats, au = s.audit;
  const tiles = [
    ['catalog', '目錄', '只存詮釋資料', `${s.assets}`, '筆已發布'],
    ['contracts', '契約', '申請審核與契約查驗、改簽', `${s.active}`, `份生效中${s.stale ? `・<b class="warnt">${s.stale} 份條件已改版</b>` : ''}`],
    ['audit', '紀錄', '雙方資料授權紀錄比對', `${au.checked}`, `已核對${au.pending ? `・<b class="warnt">${au.pending} 待核對</b>` : ''}${au.mismatch ? `・<b class="badt">${au.mismatch} 不一致</b>` : ''}`],
    ['members', '參與者管理', '入會、帳號與身分（會員憑證）', `${s.valid}/${s.orgs}`, `會員資格有效${s.apps ? `・<b class="warnt">${s.apps} 件入會申請</b>` : ''}`]
  ];
  ixShell('home', `<div class="ph"><h1>${esc(o.space.name)}・中介層</h1><span class="muted">規則手冊 v${esc(o.rulebook)}</span></div>
    ${ixHint('中介層由<b>資料空間管理機構</b>營運：審核入會、簽發會員憑證、維護資料目錄、登錄契約、核對交換指紋。資料由雙方連接器點對點傳送，<b>不經過中介層</b>；這裡只看得到詮釋資料、契約與指紋。')}
    ${s.apps ? `<div class="banner"><span class="tag warn">待審</span><b>${s.app_names && s.app_names.length ? `${esc(s.app_names.slice(0, 2).join('、'))}${s.app_names.length > 2 ? ` 等 ${s.apps} 家` : ''} 申請入會，等您審查` : `${s.apps} 件入會申請等您審查`}</b><span class="muted">通過後簽發會員憑證，對方即可登入雲端連接器</span><span class="spacer"></span><a class="btn ghost sm" href="#/members?tab=apps">前往審查 ›</a></div>` : ''}
    ${fr.length ? `<div class="banner"><span class="tag ok">新發布</span><b>${fr.slice(0, 2).map((a) => `${esc(a.provider)} 發布「${esc(a.title)}」`).join('；')}${fr.length > 2 ? ` 等 ${fr.length} 筆` : ''}</b><span class="muted">${time(fr[0].published_at)}・只收到詮釋資料，資料本身留在資料提供者端</span><span class="spacer"></span><a class="btn ghost sm" href="#/catalog">前往目錄 ›</a></div>` : ''}
    ${au.mismatch ? `<div class="banner"><span class="tag bad">不一致</span><b>${au.mismatch} 筆交換的雙方指紋不一致</b><span class="muted">資料可能在途中被改動，請通知雙方查明</span><span class="spacer"></span><a class="btn ghost sm" href="#/audit">前往稽核 ›</a></div>` : ''}
    <div class="flow">${tiles.map(([k, t, s2, n, u], i) => `<a class="ftile" href="#/${k}"><span class="fn">${i + 1}</span><b>${t}</b><small>${s2}</small><div class="fbig">${n}<span>${u}</span></div></a>${i < tiles.length - 1 ? '<span class="farr" aria-hidden="true">›</span>' : ''}`).join('')}</div>
    <div class="ph" style="margin-top:28px"><h2 class="h2" style="margin:0">最近的紀錄</h2><span class="spacer"></span><a class="btn ghost sm" href="#/ledger">全部紀錄 ›</a></div>
    ${ledgerRows(o.ledger)}`);
  const sig = o.ledger[0]?.id;
  timers.push(setInterval(async () => { if (!$('#modal').hidden) return; const n = await api('/api/ix/overview'); if (n.ledger[0]?.id !== sig) route(); }, 3000));
}
async function ixLedger() {
  await ixBadge();
  const rows = await api('/api/ix/ledger');
  ixShell('home', `<div class="ph"><h1>全部紀錄</h1><span class="muted">${rows.length} 筆（最近 500 筆）</span></div>
    ${ixHint('入會、發證、目錄、契約、傳輸與稽核的每一個事件都留下紀錄，可交給管理機構或主管機關查核。')}
    <div class="bar"><span class="spacer"></span><button class="btn ghost sm" id="csv">匯出 CSV</button><button class="btn danger sm" id="rst">清除試用紀錄</button></div>${ledgerRows(rows)}`);
  $('#csv').onclick = () => csvDown('中介層紀錄', [['時間', '類別', '組織', '內容', '編號'], ...rows.map((l) => [l.ts, IX_KIND[l.kind] || l.kind, l.org || '', l.text, l.ref || ''])]);
  $('#rst').onclick = () => {
    const d = modal('<h2>清除試用紀錄？</h2><p>會刪除所有契約、傳輸與上傳的試用資料，參與者與會員憑證保留。只在試用期間使用。</p><div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn danger" id="go">清除</button></div>');
    $('#cx', d).onclick = closeModal; $('#go', d).onclick = async () => { await api('/api/admin/reset', { body: {} }); closeModal(); toast('已清除試用紀錄'); route(); };
  };
}
function csvDown(name, rows) {
  const csv = '﻿' + rows.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `${name}_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
}

// ---------- 參與者與入會申請 ----------
async function ixMembers() {
  const tab = qp('tab') || 'orgs';
  const [ps, apps] = await Promise.all([api('/api/ix/participants'), api('/api/ix/applications')]);
  const pend = apps.filter((a) => a.status === 'pending'); ixShell.apps = pend.length;
  const head = `<div class="ph"><h1>參與者管理</h1></div>${tabsHtml([['orgs', '參與者', ps.length], ['apps', '入會申請', pend.length]], tab)}`;
  if (tab === 'apps') {
    ixShell('members', `${head}
      ${ixHint('申請者先<b>簽署加入協議、同意規則手冊</b>，中介層查核組織登記後核准。核准即簽發一張<b>會員憑證</b>，並開一個組織管理員帳號；之後同事的帳號由該組織自己管理。')}
      <div class="bar"><span class="spacer"></span><button class="btn sm" id="add">＋ 登錄入會申請</button></div>
      ${apps.length ? apps.map((a) => `<div class="card req"><dl class="kv2"><dt>組織</dt><dd><b>${esc(a.name)}</b> ${esc(a.name_en || '')}</dd><dt>統一編號</dt><dd class="mono">${esc(a.uni_no || '—')}</dd><dt>產業</dt><dd>${esc(a.sector || '—')}</dd>
        <dt>角色</dt><dd>${[a.provide ? '資料提供者' : '', a.consume ? '資料使用者' : ''].filter(Boolean).join('、')}</dd><dt>聯絡人</dt><dd>${esc(a.contact || '—')} <span class="faint">${esc(a.email || '')}</span></dd>
        <dt>說明</dt><dd>${esc(a.intro || '—')}</dd><dt>入會文件</dt><dd><span class="okt">✓</span> 加入協議已簽署　<span class="okt">✓</span> 同意規則手冊 v${esc(a.rulebook || '1.0')}</dd><dt>申請時間</dt><dd>${time(a.created_at)}</dd>
        ${a.status !== 'pending' ? `<dt>結果</dt><dd>${a.status === 'approved' ? '<span class="tag ok"><i></i>已核准，已簽發會員憑證</span>' : `<span class="tag bad"><i></i>未核准</span> <span class="muted">理由：${esc(a.reason || '')}</span>`} <span class="faint">${time(a.decided_at)}</span></dd>` : ''}</dl>
        ${a.status === 'pending' ? `<div class="acts"><button class="btn ghost" data-no="${a.id}">不核准</button><button class="btn" data-ok="${a.id}">核准，簽發會員憑證</button></div>` : ''}</div>`).join('') : '<div class="card empty">目前沒有入會申請。</div>'}`);
    bindTabs((k) => (location.hash = '#/members?tab=' + k));
    $('#add').onclick = appDialog;
    $('#main').querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => approveApp(apps.find((a) => a.id === Number(b.dataset.ok)))));
    $('#main').querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => reasonDlg('不核准這件入會申請？', '理由會通知申請者，例如「組織登記資料不符，請補件」。', '不核准', (r) => api(`/api/ix/applications/${b.dataset.no}/reject`, { body: { reason: r } }), '已通知申請者')));
    return;
  }
  ixShell('members', `${head}
    ${ixHint('每個參與者持有一張<b>會員憑證</b>。暫停或撤銷後，該組織的連接器立即無法登入，資料目錄也暫不顯示它的資料；既有契約的取用同樣會被拒絕。')}
    <div class="tblwrap"><table class="tbl2"><thead><tr><th>組織</th><th>角色</th><th>會員憑證</th><th>規則手冊</th><th>已發布</th><th>生效契約</th><th>帳號</th><th></th></tr></thead><tbody>
    ${ps.map((o) => `<tr><td><b>${esc(o.name)}</b><div class="sub mono">${esc(o.did)}</div></td><td class="nowrap">${[o.can_provide ? '提供' : '', o.can_consume ? '使用' : ''].filter(Boolean).join('＋')}</td>
      <td>${credTag(o.cred)}${o.cred ? `<div class="sub mono">${esc(o.cred.no)}・至 ${date(o.cred.expires_at)}</div>` : ''}${o.cred && o.cred.reason ? `<div class="sub">理由：${esc(o.cred.reason)}</div>` : ''}</td>
      <td>v${esc(o.cred ? o.cred.rulebook : '—')}</td><td>${o.assets}</td><td>${o.contracts}</td><td>${o.users}</td>
      <td class="nowrap">${o.cred && o.cred.status === 'valid' ? `<button class="btn ghost sm" data-sus="${o.id}" data-n="${esc(o.name)}">暫停</button> <button class="btn danger sm" data-rev="${o.id}" data-n="${esc(o.name)}">撤銷</button>` : o.cred && o.cred.status === 'suspended' ? `<button class="btn sm" data-res="${o.id}">恢復</button> <button class="btn danger sm" data-rev="${o.id}" data-n="${esc(o.name)}">撤銷</button>` : `<button class="btn sm" data-iss="${o.id}">重新簽發</button>`}</td></tr>`).join('')}</tbody></table></div>`);
  bindTabs((k) => (location.hash = '#/members?tab=' + k));
  const M = $('#main');
  M.querySelectorAll('[data-sus]').forEach((b) => (b.onclick = () => reasonDlg(`暫停「${b.dataset.n}」的會員資格？`, '暫停後該組織的連接器立即登出、無法登入，可隨時恢復。理由會記錄並通知該組織。', '暫停', (r) => api(`/api/ix/participants/${b.dataset.sus}/suspend`, { body: { reason: r } }), '已暫停會員資格')));
  M.querySelectorAll('[data-rev]').forEach((b) => (b.onclick = () => reasonDlg(`撤銷「${b.dataset.n}」的會員憑證？`, '撤銷是永久的：憑證列入撤銷清單，其他連接器驗證時會拒絕。要再加入須重新簽發。', '撤銷', (r) => api(`/api/ix/participants/${b.dataset.rev}/revoke`, { body: { reason: r } }), '已撤銷會員憑證', true)));
  M.querySelectorAll('[data-res]').forEach((b) => (b.onclick = async () => { await api(`/api/ix/participants/${b.dataset.res}/restore`, { body: {} }); toast('已恢復會員資格'); route(); }));
  M.querySelectorAll('[data-iss]').forEach((b) => (b.onclick = async () => { await api(`/api/ix/participants/${b.dataset.iss}/reissue`, { body: {} }); toast('已重新簽發會員憑證'); route(); }));
}
function reasonDlg(title, sub, btn, call, done, danger) {
  const d = modal(`<h2>${esc(title)}</h2><p class="muted">${esc(sub)}</p><div class="field"><label for="rr">理由（必填）</label><textarea id="rr" rows="3"></textarea></div><div class="err" id="re"></div>
    <div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn ${danger ? 'danger' : ''}" id="go">${esc(btn)}</button></div>`);
  $('#cx', d).onclick = closeModal;
  $('#go', d).onclick = async () => { const r = $('#rr', d).value.trim(); if (!r) { $('#re', d).textContent = '請寫下理由'; return; } try { await call(r); closeModal(); toast(done); route(); } catch (e) { $('#re', d).textContent = e.message; } };
}
function appDialog() {
  const d = modal(`<h2>登錄入會申請</h2><p class="muted">正式環境由申請者在入會網頁自行填寫並線上簽署；測試環境由營運者代為登錄。</p>
    <div class="grid2"><div class="field"><label for="an">組織名稱</label><input id="an"></div><div class="field"><label for="ae">英文名稱</label><input id="ae"></div>
    <div class="field"><label for="au">統一編號</label><input id="au" inputmode="numeric" maxlength="8"></div><div class="field"><label for="as">產業</label><input id="as" placeholder="例如：旅運服務"></div>
    <div class="field"><label for="ac">聯絡人</label><input id="ac"></div><div class="field"><label for="am">Email</label><input id="am" type="email"></div></div>
    <div class="field"><label>角色</label><label class="chk"><input type="checkbox" id="ap" checked> 資料提供者</label> <label class="chk"><input type="checkbox" id="ak" checked> 資料使用者</label></div>
    <div class="field"><label for="ai">想做什麼</label><input id="ai" placeholder="一句話說明加入資料空間的目的"></div>
    <div class="info"><label class="chk"><input type="checkbox" id="ag"> 申請者已簽署<b>加入協議</b>，並同意<b>規則手冊</b>現行版本</label></div><div class="err" id="ar"></div>
    <div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn" id="go">送出</button></div>`);
  $('#cx', d).onclick = closeModal;
  $('#go', d).onclick = async () => {
    if (!$('#ag', d).checked) { $('#ar', d).textContent = '要先簽署加入協議、同意規則手冊，才能進入審查'; return; }
    try { await api('/api/ix/applications', { body: { name: $('#an', d).value, name_en: $('#ae', d).value, uni_no: $('#au', d).value, sector: $('#as', d).value, contact: $('#ac', d).value, email: $('#am', d).value, provide: $('#ap', d).checked, consume: $('#ak', d).checked, intro: $('#ai', d).value } }); closeModal(); toast('已登錄入會申請'); route(); }
    catch (e) { $('#ar', d).textContent = e.message; }
  };
}
function approveApp(a) {
  const sug = (a.name_en || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 16) || 'org' + a.id;
  const d = modal(`<h2>核准「${esc(a.name)}」入會</h2>
    <div class="trust"><b>核准後會發生什麼</b><div class="tchain"><span><small>① 查核</small>組織登記<em>統一編號 ${esc(a.uni_no || '—')}（測試環境不連線查核）</em></span><i>→</i><span><small>② 簽發</small>會員憑證<em>所屬：交通資料空間・規則手冊 v${esc(a.rulebook || '1.0')}・效期一年</em></span><i>→</i><span><small>③ 開通</small>組織管理員帳號<em>第一次登入雲端連接器時設定自己的密碼</em></span></div></div>
    <div class="field" style="margin-top:14px"><label for="un">組織管理員帳號</label><input id="un" value="${esc(sug)}"></div><div class="err" id="ue"></div>
    <div class="acts"><button class="btn ghost" id="cx">取消</button><button class="btn" id="go">核准，簽發會員憑證</button></div>`);
  $('#cx', d).onclick = closeModal;
  $('#go', d).onclick = async () => {
    try {
      const r = await api(`/api/ix/applications/${a.id}/approve`, { body: { username: $('#un', d).value } });
      const m = modal(`<h2>已核准，會員憑證 ${esc(r.cred)} 已簽發</h2><p class="muted">密碼只顯示這一次，請交給該組織的管理員，請對方登入雲端連接器後設定自己的密碼。</p>
        <dl class="kv2"><dt>身分（DID）</dt><dd class="mono">${esc(r.did)}</dd><dt>帳號</dt><dd class="mono">${esc(r.username)}</dd><dt>密碼</dt><dd class="mono"><b>${esc(r.password)}</b></dd></dl>
        <div class="acts"><button class="btn ghost" id="cp">複製帳號密碼</button><button class="btn" id="ok">完成</button></div>`);
      $('#cp', m).onclick = () => { navigator.clipboard.writeText(`帳號：${r.username}\n密碼：${r.password}`); toast('已複製'); };
      $('#ok', m).onclick = () => { closeModal(); route(); };
    } catch (e) { $('#ue', d).textContent = e.message; }
  };
}

// ---------- 會員憑證 ----------
async function ixCreds() {
  await ixBadge();
  const d = await api('/api/ix/credentials');
  ixShell('creds', `<div class="ph"><h1>參與者管理・會員憑證</h1></div>
    ${ixHint('每個參與者只有一張<b>會員憑證</b>，入會審查通過後由中介層簽發。點選任一列可看憑證內容。')}
    <div class="tblwrap"><table class="tbl2 click"><thead><tr><th>憑證編號</th><th>持有者</th><th>類型</th><th>所屬資料空間</th><th>規則手冊</th><th>簽發／有效至</th><th>狀態</th></tr></thead><tbody>
    ${d.rows.map((c) => `<tr data-vc="${c.id}"><td class="mono">${esc(c.no)}</td><td><b>${esc(c.org)}</b><div class="sub mono">${esc(c.did)}</div></td><td class="mono">${esc(c.type)}</td><td>交通資料空間</td><td>v${esc(c.rulebook)}</td><td class="nowrap">${date(c.issued_at)} ～ ${date(c.expires_at)}</td><td>${credTag(c)}</td></tr>`).join('')}</tbody></table></div>
`);
  $('#main').querySelectorAll('[data-vc]').forEach((r) => (r.onclick = () => {
    const c = d.rows.find((x) => x.id === Number(r.dataset.vc));
    const m = modal(`<h2>${esc(c.no)}・${esc(c.org)}</h2><p class="muted">W3C Verifiable Credential（測試環境為示意，未實際簽章；正式環境由中介層的簽發服務依 Eclipse Decentralized Claims Protocol 簽發）</p>
      <pre class="vcjson">${esc(JSON.stringify(c.vc, null, 2))}</pre><div class="acts"><button class="btn" id="cx">關閉</button></div>`, true);
    $('#cx', m).onclick = closeModal;
  }));
}

// ---------- 資料目錄 ----------
async function ixCatalog() {
  await ixBadge();
  const rows = await api('/api/ix/catalog');
  const pub = rows.filter((a) => a.status === 'published');
  const freshIds = new Set((ixShell.fresh || []).map((a) => a.id));
  const maxPub = pub.reduce((m, a) => (a.published_at > m ? a.published_at : m), localStorage.getItem(CAT_SEEN) || '');
  localStorage.setItem(CAT_SEEN, maxPub); ixShell.fresh = [];
  ixShell('catalog', `<div class="ph"><h1>目錄</h1><span class="muted">${pub.length} 筆已發布</span></div>
    ${ixHint('中介層只保存<b>詮釋資料與使用條件</b>（名稱、說明、更新頻率、條件版本），資料本身留在提供者端。提供者存成草稿的資料集不會出現在這裡。提供者的會員資格被暫停時，資料暫不顯示在參與者的目錄。')}
    ${rows.length ? `<div class="tblwrap"><table class="tbl2 click"><thead><tr><th>資料集</th><th>提供者</th><th>類型</th><th>要求憑證</th><th>條件版本</th><th>更新頻率</th><th>生效契約</th><th>狀態</th></tr></thead><tbody>
    ${rows.map((a) => `<tr data-a="${a.id}" class="${freshIds.has(a.id) ? 'rownew' : ''}"><td><b>${esc(a.title)}</b>${freshIds.has(a.id) ? ` <span class="tag ok">新</span><div class="sub okt">${esc(a.provider)} 於 ${time(a.published_at)} 發布</div>` : ''}${a.summary ? `<div class="sub">${esc(a.summary.slice(0, 80))}${a.summary.length > 80 ? '…' : ''}</div>` : ''}</td><td class="nowrap">${esc(a.provider)}${a.open_src ? '<div class="sub">開放資料平臺（非參與者）</div>' : a.member ? '' : '<div class="sub badt">會員資格暫停</div>'}</td>
      <td>${a.open ? '<span class="tag a">開放資料</span>' : '<span class="tag">共享資料</span>'}</td><td class="mono">${a.open ? '—' : esc(J(a.creds, ['MembershipCredential']).filter((k) => k === 'MembershipCredential').join('、') || 'MembershipCredential')}</td>
      <td>${a.open ? '—' : `第 ${a.version || 1} 版`}</td><td>${esc(a.freq || '—')}</td><td>${a.active}</td><td>${a.status === 'published' ? (a.member || a.open_src ? '<span class="tag ok"><i></i>已發布</span>' : '<span class="tag warn"><i></i>暫不顯示</span>') : '<span class="tag"><i></i>已撤下</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">目錄還是空的。</div>'}`);
  // 點選資料集：看提供者發布的完整詮釋資料（含拖放時解析出的欄位、頁數、關鍵字）與使用條件
  $('#main').querySelectorAll('[data-a]').forEach((r) => (r.onclick = () => {
    const a = rows.find((x) => x.id === Number(r.dataset.a));
    const creds = a.open ? [] : J(a.creds, ['MembershipCredential']).filter((k) => k === 'MembershipCredential');
    const fmt = fmtOf(a) || a.fmt || '—';
    const src = a.file_name ? `檔案上傳（${esc(a.file_name)}）` : a.open ? '開放資料 API（TDX）' : 'API 即時介接';
    const sec = (t, rows) => `<div class="dmsub">${t}</div><dl class="kv2">${rows.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    const dcat = { '@context': { dcat: 'http://www.w3.org/ns/dcat#', dct: 'http://purl.org/dc/terms/', odrl: 'http://www.w3.org/ns/odrl/2/' }, '@type': 'dcat:Dataset',
      '@id': `urn:asset:${a.id}`, 'dct:title': a.title, 'dct:description': a.summary || '', 'dct:publisher': a.provider_did || a.provider, 'dcat:theme': a.category || '',
      'dct:accrualPeriodicity': a.freq || '', 'dct:issued': a.published_at, 'dcat:version': String(a.version || 1),
      'dcat:distribution': { '@type': 'dcat:Distribution', 'dct:format': fmt, ...(a.file_bytes ? { 'dcat:byteSize': a.file_bytes } : {}) },
      ...(a.open ? {} : { 'odrl:hasPolicy': { '@type': 'odrl:Offer', 'odrl:permission': [{ 'odrl:action': a.policy_action || 'use', 'odrl:constraint': [{ 'odrl:leftOperand': 'odrl:elapsedTime', 'odrl:operator': 'odrl:lteq', 'odrl:rightOperand': `P${a.policy_days}D` }, ...creds.map((c) => ({ 'odrl:leftOperand': 'MembershipCredential', 'odrl:operator': 'odrl:eq', 'odrl:rightOperand': 'active' }))] }], ...(a.no_redistribute ? { 'odrl:prohibition': [{ 'odrl:action': 'odrl:distribute' }] } : {}) } }) };
    const m = modal(`<h2>${esc(a.title)}</h2><p class="muted">${esc(a.provider)}・${a.open ? '開放資料' : `共享資料・第 ${a.version || 1} 版條件`}</p>
      ${tabsHtml([['meta', '詮釋資料'], ['json', 'DCAT JSON-LD']], 'meta')}
      <div id="pm">
      ${sec('基本資訊', [['識別碼', `<span class="mono">urn:asset:${a.id}</span>`], ['名稱', `<b>${esc(a.title)}</b>`], ['說明', esc(a.summary || '—')], ['主題分類', esc(a.category || '—')], ['提供者', `${esc(a.provider)}${a.open_src ? '（開放資料平臺，非參與者）' : ''}${a.provider_did && !a.open_src ? `<div class="sub mono">${esc(a.provider_did)}</div>` : ''}`]])}
      ${sec('發布與版本', [['資料來源', src], ['格式', esc(fmt)], a.file_bytes ? ['大小', fmtKB(a.file_bytes)] : null, a.rows_n ? ['筆數', Number(a.rows_n).toLocaleString() + ' 筆'] : null, ['更新頻率', esc(a.freq || '—')], ['條件版本', a.open ? '—' : `第 ${a.version || 1} 版`], ['首次建立', time(a.created_at)], ['發布時間', time(a.published_at)], ['狀態', a.status === 'published' ? '已發布' : '已撤下']])}
      ${a.open ? sec('取用方式', [['契約', '開放資料，不需協商契約'], ['授權', '依政府資料開放授權條款']]) : sec('使用條件（ODRL）', [['允許動作', esc(a.policy_action || '—')], ['授權效期', `自簽署起 ${a.policy_days} 天`], a.policy_purpose ? ['限定目的', esc(a.policy_purpose)] : null, ['再散布', a.no_redistribute ? '禁止' : '允許'], ['要求憑證', `<span class="mono">${creds.join('、') || 'MembershipCredential'}</span>`], ['使用規範', termsHtml(J(a.terms, [])) || '—']])}
      ${assetMetaHtml(a) || '<div class="dmsub">內容結構</div><p class="muted">這筆是 API 即時介接，提供者發布時沒有上傳樣本檔，所以沒有解析出欄位。</p>'}
      </div>
      <pre class="vcjson" id="pj" hidden>${esc(JSON.stringify(dcat, null, 2))}</pre>
      <p class="foot">中介層只保存這些詮釋資料與使用條件，資料本身留在提供者的連接器。</p><div class="acts"><button class="btn" id="cx">關閉</button></div>`, true);
    m.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { const k = b.dataset.tab; $('#pm', m).hidden = k !== 'meta'; $('#pj', m).hidden = k !== 'json'; m.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#cx', m).onclick = closeModal;
  }));
}

// ---------- 契約 ----------
async function ixContracts() {
  await ixBadge();
  const rows = await api('/api/ix/contracts');
  const act = rows.filter((c) => c.status === 'active'), stale = act.filter((c) => c.version < c.asset_version), pend = rows.filter((c) => c.status === 'pending');
  const done = rows.filter((c) => ['superseded', 'retired'].includes(c.status));
  ixShell('contracts', `<div class="ph"><h1>契約</h1></div>
    ${ixHint('契約由雙方連接器依 DSP 協商，中介層負責<b>登錄與查驗</b>。契約成立後條件固定；資料提供者修改使用條件只影響<b>之後的新契約</b>。要讓既有資料使用者適用新條件，做法是<b>改簽</b>：成立一份新契約，舊契約退役（對照 DSP、Catena-X 與 Tractus-X EDC 的 Agreement Retirement）。')}
    <div class="stats"><div class="stat"><b>${act.length}</b><span>生效中</span></div><div class="stat"><b class="${pend.length ? 'warnt' : ''}">${pend.length}</b><span>協商中（待資料提供者核准）</span></div><div class="stat"><b class="${stale.length ? 'warnt' : ''}">${stale.length}</b><span>條件已改版、尚未改簽</span></div><div class="stat"><b>${done.length}</b><span>已改簽或退役</span></div></div>
    ${rows.length ? `<div class="tblwrap"><table class="tbl2 click"><thead><tr><th>契約</th><th>資料集</th><th>資料提供者 → 資料使用者</th><th>條件版本</th><th>狀態</th><th>有效至</th></tr></thead><tbody>
    ${rows.map((c) => `<tr data-ct="${c.id}"><td class="mono nowrap">${esc(c.no)}${c.renew_of_no ? `<div class="sub">改簽，取代 ${esc(c.renew_of_no)}</div>` : ''}${c.renewed_by_no ? `<div class="sub">由 ${esc(c.renewed_by_no)} 取代</div>` : ''}</td><td>${esc(c.title)}</td><td class="nowrap">${esc(c.provider)} → ${esc(c.consumer)}</td>
      <td class="nowrap">第 ${c.version} 版${c.status === 'active' && c.version < c.asset_version ? `<div class="sub warnt">現行第 ${c.asset_version} 版${c.renew_due ? `・須於 ${date(c.renew_due)} 前改簽` : '・可照原條件到期'}</div>` : ''}</td>
      <td>${tag(c.status)}${c.reason ? `<div class="sub">理由：${esc(c.reason)}</div>` : ''}</td><td class="nowrap">${['superseded', 'retired', 'terminated', 'expired'].includes(c.status) && c.ended_at ? `<span class="faint">${date(c.ended_at)} 結束</span>` : date(c.expires_at)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">還沒有契約。</div>'}`);
  $('#main').querySelectorAll('[data-ct]').forEach((r) => (r.onclick = () => ixContractDlg(r.dataset.ct)));
}

async function ixContractDlg(id) {
  const c = await api('/api/ix/contracts/' + id);
  const sec = (t, rows) => `<div class="dmsub">${t}</div><dl class="kv2">${rows.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const stale = c.status === 'active' && c.version < c.asset_version;
  const m = modal(`<h2>${esc(c.no)}・${esc(c.title)}</h2><p class="muted">${esc(c.provider)} → ${esc(c.consumer)}　${tag(c.status)}</p>
    ${stale ? `<div class="banner"><span class="tag warn">條件已改版</span><b>資料提供者已把使用條件改到第 ${c.asset_version} 版</b><span class="muted">${c.renew_due ? `資料使用者須於 ${date(c.renew_due)} 前改簽，逾期退役` : '資料使用者可照原條件用到期滿'}</span></div>` : ''}
    ${tabsHtml([['meta', '契約內容'], ['tx', '傳輸紀錄', c.transfers.length], ['json', 'ODRL 契約']], 'meta')}
    <div id="cm">
    ${sec('雙方', [['資料提供者', `<b>${esc(c.provider)}</b><div class="sub mono">${esc(c.provider_did || '')}</div>`], ['資料使用者', `<b>${esc(c.consumer)}</b><div class="sub mono">${esc(c.consumer_did || '')}</div>`]])}
    ${sec('標的', [['資料集', `<b>${esc(c.title)}</b><div class="sub mono">urn:asset:${c.asset_id}</div>`], ['說明', esc(c.summary || '—')]])}
    ${sec('使用條件（Usage Policy，簽署當時的版本）', [['條件版本', `第 ${c.version} 版${stale ? `<span class="warnt">（現行第 ${c.asset_version} 版）</span>` : ''}`], ['允許動作', esc(c.policy.action || '—')], ['使用目的', esc(c.purpose || '—')], ['再散布', c.policy.no_redistribute ? '禁止' : '允許'], ['要求憑證', '<span class="mono">MembershipCredential</span>'], ['使用規範', termsHtml(c.terms) || '—'], c.note ? ['協商意見', esc(c.note)] : null])}
    ${sec('時程與狀態', [['申請時間', time(c.created_at)], ['核准時間', c.decided_at ? time(c.decided_at) : '—'], ['有效至', c.expires_at ? date(c.expires_at) : '—'], c.ended_at ? ['結束時間', time(c.ended_at)] : null, c.renew_of_no ? ['改簽', `取代 <span class="mono">${esc(c.renew_of_no)}</span>`] : null, c.renewed_by_no ? ['改簽', `由 <span class="mono">${esc(c.renewed_by_no)}</span> 取代`] : null, c.reason ? ['理由', esc(c.reason)] : null, c.hash ? ['契約指紋', `<span class="mono" title="${esc(c.hash)}">${esc(c.hash.slice(0, 24))}…</span>`] : null])}
    </div>
    <div id="ct" hidden>${c.transfers.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr><th>傳輸</th><th>時間</th><th>筆數</th><th>核對</th></tr></thead><tbody>${c.transfers.map((t) => `<tr><td class="mono">${esc(t.no)}</td><td class="nowrap">${time(t.finished_at || t.started_at)}</td><td>${t.records ?? '—'}</td><td>${checkTag(t.check)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">這份契約還沒有傳輸紀錄。</div>'}</div>
    <pre class="vcjson" id="cj" hidden>${esc(JSON.stringify(c.odrl, null, 2))}</pre>
    <p class="foot">契約由雙方連接器依 DSP 協商成立，中介層登錄並保存條件與指紋，不經手資料本身。</p><div class="acts"><button class="btn" id="cx">關閉</button></div>`, true);
  m.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { const k = b.dataset.tab; $('#cm', m).hidden = k !== 'meta'; $('#ct', m).hidden = k !== 'tx'; $('#cj', m).hidden = k !== 'json'; m.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#cx', m).onclick = closeModal;
}

// ---------- 稽核 ----------
async function ixAudit() {
  await ixBadge();
  const tab = qp('tab') || 'once';
  const { tx, wins } = await api('/api/ix/audit');
  const list = tab === 'stream' ? wins : tx;
  const n = { checked: 0, pending: 0, mismatch: 0, denied: 0 }; for (const t of list) n[t.check]++;
  ixShell('audit', `<div class="ph"><h1>紀錄</h1></div>
    ${tabsHtml([['once', '單次傳輸', tx.length], ['stream', '持續傳輸（分時段）', wins.length]], tab)}
    ${ixHint('傳輸結束後，資料提供者與資料使用者的連接器各自對送出／收到的資料算 SHA-256 <b>資料授權紀錄</b>回報中介層。兩份都到之前是<b>待核對</b>；相同為<b>已核對</b>；不同為<b>不一致</b>，代表資料可能在途中被改動，要通知雙方查明。')}
    <div class="stats"><div class="stat"><b class="okt">${n.checked}</b><span>已核對</span></div><div class="stat"><b class="${n.pending ? 'warnt' : ''}">${n.pending}</b><span>待核對</span></div><div class="stat"><b class="${n.mismatch ? 'badt' : ''}">${n.mismatch}</b><span>不一致</span></div><div class="stat"><b>${n.denied}</b><span>拒絕或失敗</span></div></div>
    <div class="bar"><span class="spacer"></span><button class="btn ghost sm" id="csv" ${list.length ? '' : 'disabled'}>匯出 CSV</button></div>
    ${list.length ? `<div class="tblwrap"><table class="tbl2"><thead><tr><th>時間</th><th>${tab === 'stream' ? '時段／契約' : '傳輸／契約'}</th><th>資料集</th><th>資料提供者 → 資料使用者</th><th>筆數</th><th>資料提供者指紋</th><th>資料使用者指紋</th><th>核對</th></tr></thead><tbody>
    ${list.map((t) => { const hp = tab === 'stream' ? t.digest_p : t.sha_p, hc = tab === 'stream' ? t.digest_c : t.sha_c; return `<tr class="${t.check === 'mismatch' ? 'rowbad' : ''}"><td class="nowrap">${time(tab === 'stream' ? t.win_end : t.at)}</td><td class="mono nowrap">${tab === 'stream' ? `${time(t.win_start)}–` : esc(t.no)}<div class="sub mono">${esc(t.contract_no)}</div></td><td>${esc(t.title)}</td><td class="nowrap">${esc(t.provider)} → ${esc(t.consumer)}</td><td>${t.records ?? '—'}</td>
      <td class="mono" title="${esc(hp || '')}">${hp ? esc(hp.slice(0, 12)) + '…' : '<span class="faint">尚未回報</span>'}</td><td class="mono" title="${esc(hc || '')}">${hc ? esc(hc.slice(0, 12)) + '…' : '<span class="faint">尚未回報</span>'}</td><td>${checkTag(t.check)}${t.check === 'denied' && t.message ? `<div class="sub">${esc(t.message)}</div>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card empty">還沒有稽核紀錄。</div>'}`);
  bindTabs((k) => (location.hash = '#/audit?tab=' + k));
  const cb = $('#csv'); if (cb) cb.onclick = () => csvDown('中介層稽核', [['時間', '編號', '契約', '資料集', '資料提供者', '資料使用者', '筆數', '資料提供者SHA-256', '資料使用者SHA-256', '核對'],
    ...list.map((t) => [tab === 'stream' ? t.win_end : t.at, tab === 'stream' ? t.win_start : t.no, t.contract_no, t.title, t.provider, t.consumer, t.records ?? '', tab === 'stream' ? t.digest_p : t.sha_p, tab === 'stream' ? t.digest_c : t.sha_c, CHECK[t.check][1]])]);
  if (list.some((t) => t.check === 'pending')) timers.push(setInterval(async () => { if (!$('#modal').hidden) return; const x = await api('/api/ix/audit'); const l2 = tab === 'stream' ? x.wins : x.tx; if (JSON.stringify(l2.map((t) => t.check)) !== JSON.stringify(list.map((t) => t.check))) route(); }, 3000));
}

// ---------- 規則手冊與委任關係 ----------
const RULES = [
  ['入會資格與審查', '組織須有合法登記（統一編號），簽署加入協議並同意本規則手冊，經中介層查核後入會。'],
  ['會員憑證', '一個資料空間一張會員憑證（MembershipCredential），記錄所屬資料空間與規則手冊版本，效期一年。不另發領域憑證或政府機關憑證。'],
  ['資料目錄', '中介層只保存詮釋資料與使用條件，資料本身留在提供者端。'],
  ['契約與條件變更', '契約由雙方依 DSP 協商，成立後條件固定。條件改版只適用新契約；既有資料使用者可改簽（成立新契約、舊契約退役），或照原條件用到期滿。條件修改屬必要時，資料提供者可要求 30／60／90 天內改簽，逾期退役。'],
  ['交換與稽核', '資料由雙方連接器點對點傳送，不經過中介層。傳輸後雙方回報資料授權紀錄，中介層核對並保存紀錄。'],
  ['停權與退出', '違反規則手冊時，中介層可暫停或撤銷會員憑證；暫停期間連接器無法登入、目錄暫不顯示其資料。退出後既有契約依契約約定處理。']
];
async function ixRulebook() {
  await ixBadge();
  const d = await api('/api/ix/rulebook');
  const cur = d.versions.find((v) => v.current) || d.versions[0];
  ixShell('rulebook', `<div class="ph"><h1>契約・規則手冊</h1><span class="muted">現行 v${esc(cur.ver)}・${date(cur.published_at)} 發布</span></div>
    <div class="trust"><b>管理機構、中介層與參與者的關係</b><div class="tchain"><span><small>① 訂規則、委任</small>資料空間管理機構<em>訂定規則手冊；委任中介層營運；是會員憑證的信任來源</em></span><i>→</i><span><small>② 依規則營運</small>中介層<em>審核入會、簽發會員憑證、維護目錄、登錄契約、核對指紋；不經手資料</em></span><i>→</i><span><small>③ 交換資料</small>參與者連接器<em>出示會員憑證、依契約點對點傳送、回報指紋</em></span></div></div>
    <h2 class="h2" style="margin-top:24px">v${esc(cur.ver)} 重點</h2>
    <div class="rules">${RULES.map(([t, s], i) => `<div class="card rule"><span class="fn">${i + 1}</span><div><b>${t}</b><p>${s}</p></div></div>`).join('')}</div>
    <h2 class="h2" style="margin-top:24px">版本與會員</h2>
    <div class="tblwrap"><table class="tbl2"><thead><tr><th>版本</th><th>名稱</th><th>發布</th><th>持有此版本會員憑證</th><th></th></tr></thead><tbody>
    ${d.versions.map((v) => `<tr><td class="mono">v${esc(v.ver)}</td><td>${esc(v.title)}</td><td>${date(v.published_at)}</td><td>${(d.members.find((m) => m.rulebook === v.ver) || { n: 0 }).n} 個組織</td><td>${v.current ? '<span class="tag ok"><i></i>現行</span>' : ''}</td></tr>`).join('')}</tbody></table></div>
    <p class="faint" style="margin-top:12px">規則手冊內容為測試環境示意，正式條文以管理機構公告為準。</p>`);
}

// ---------- 帳號 ----------
async function ixAccounts() {
  await ixBadge();
  const rows = await api('/api/admin/users');
  ixShell('accounts', `<div class="ph"><h1>參與者管理・營運帳號</h1></div>
    ${ixHint('參與者同事的帳號由各組織管理員自行管理；這裡只處理忘記密碼與停用。系統不寄任何啟用信或通知信：帳號在測試環境建立時即可登入，由營運者把帳號密碼另行交給對方；對方第一次登入後要改成自己的密碼。')}
    <div class="tblwrap"><table class="tbl2"><thead><tr><th>帳號</th><th>姓名</th><th>組織</th><th>最近登入</th><th>帳號狀態</th><th></th></tr></thead><tbody>
    ${rows.map((u) => `<tr><td class="mono">${esc(u.username)}</td><td>${esc(u.name)}</td><td>${u.is_admin ? '中介層營運者' : esc(u.org || '—')}</td><td class="nowrap">${time(u.last_login)}</td><td>${!u.active ? '<span class="tag"><i></i>已停用</span>' : !u.last_login ? '<span class="tag warn"><i></i>尚未登入</span>' : u.must_change ? '<span class="tag warn"><i></i>待設定密碼</span>' : '<span class="tag ok"><i></i>使用中</span>'}</td>
      <td class="nowrap">${u.username === me.username ? '' : `<button class="btn ghost sm" data-rp="${u.id}" data-u="${esc(u.username)}">重設密碼</button> <button class="btn ghost sm" data-tg="${u.id}">${u.active ? '停用' : '啟用'}</button>`}</td></tr>`).join('')}</tbody></table></div>`);
  $('#main').querySelectorAll('[data-rp]').forEach((b) => (b.onclick = async () => { const r = await api(`/api/admin/users/${b.dataset.rp}/reset`, { body: {} }); pwBox('已重設密碼', b.dataset.u, r.password); }));
  $('#main').querySelectorAll('[data-tg]').forEach((b) => (b.onclick = async () => { await api(`/api/admin/users/${b.dataset.tg}/toggle`, { body: {} }); route(); }));
}

const IXV = { home: ixHome, ledger: ixLedger, members: ixMembers, creds: ixCreds, catalog: ixCatalog, contracts: ixContracts, audit: ixAudit, rulebook: ixRulebook, accounts: ixAccounts };

// 中介層（Intermediary）：由資料空間管理機構營運，不經手資料本身
// 職責依 12/16 會前會與後續討論的共識：
//   1. 參與者管理：入會審查 → 簽署加入協議、同意規則手冊 → 發一張會員憑證（MembershipCredential）
//   2. 憑證：一個資料空間一張會員憑證，記錄所屬資料空間與規則手冊版本；不另發領域憑證、不發政府機關憑證
//   3. 資料目錄：只存詮釋資料與使用條件；草稿留在提供者連接器
//   4. 契約：契約成立後條件固定；條件改版只影響新契約，改簽＝成立新契約、舊契約退役（對照 DSP、Catena-X、Tractus-X EDC）
//   5. 稽核：雙方連接器回報資料授權紀錄，中介層核對（待核對／已核對／不一致）
const SPACE = { id: 'did:web:dataspace.tw:transport', name: '交通資料空間', en: 'Taiwan Mobility Data Space' };
const ISSUER = 'did:web:dataspace.tw:authority';
const credNo = (id) => 'MC-' + (1000 + Number(id));

// 示範用入會申請：原點社會企業（奉茶行動 App）；聯絡資訊為示範，不寄任何通知
const DEMO_APP = ['原點社會企業股份有限公司', 'Origin Social Enterprise', '82797693', '社會企業・永續生活服務', '黃暐程（負責人）', '', 1, 1,
  '奉茶行動 App：想取用即時交通與共享單車站點資訊，幫使用者規劃沿途的免費飲水（奉茶）站；也可提供全臺奉茶站點資料'];

function mount(app, h) {
  const { auth, asRole, q, one, run, log, ctNo, txNo, expireContracts, genPw, hashPw, didOf, store, contractK, kOfContract } = h;
  const op = [auth, asRole('operator')];

  // ---------- 啟動時補齊：規則手冊 v1.0、每個既有組織一張會員憑證、互認清單 ----------
  if (!one('SELECT ver FROM rulebooks LIMIT 1')) {
    run('INSERT INTO rulebooks (ver, title, summary, current) VALUES (?,?,?,1)', '1.0', '交通資料空間規則手冊',
      '入會資格與審查、會員憑證、資料目錄與可見範圍、契約與條件變更、交換稽核、停權與退出');
  }
  // 開放資料平臺（例如 TDX）不是資料空間參與者：只代表開放資料的來源，不發會員憑證、不列入參與者
  run(`UPDATE orgs SET open_src = 1 WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.org_id = orgs.id OR u.alt_org = orgs.id)
    AND EXISTS (SELECT 1 FROM assets a WHERE a.org_id = orgs.id) AND NOT EXISTS (SELECT 1 FROM assets a WHERE a.org_id = orgs.id AND COALESCE(a.open, 0) = 0)`);
  run("DELETE FROM credentials WHERE org_id IN (SELECT id FROM orgs WHERE open_src = 1)");
  run('DELETE FROM ledger WHERE org_id IN (SELECT id FROM orgs WHERE open_src = 1)');
  for (const o of q('SELECT o.id, o.created_at FROM orgs o WHERE COALESCE(o.open_src, 0) = 0 AND NOT EXISTS (SELECT 1 FROM credentials c WHERE c.org_id = o.id)')) {
    run("INSERT INTO credentials (org_id, space, rulebook, issued_at, expires_at) VALUES (?,?,?,?, datetime(?, '+1 year'))", o.id, SPACE.id, '1.0', o.created_at, o.created_at);
  }
  run("DELETE FROM trusted_spaces WHERE status <> 'self'");
  if (!one('SELECT id FROM trusted_spaces LIMIT 1')) {
    run('INSERT INTO trusted_spaces (name, authority, did, status, note) VALUES (?,?,?,?,?)', SPACE.name + '（本空間）', '資料空間管理機構', SPACE.id, 'self', '本空間會員憑證的簽發者');
  }
  if (!one('SELECT id FROM applications LIMIT 1')) {
    run('INSERT INTO applications (name, name_en, uni_no, sector, contact, email, provide, consume, intro, rulebook) VALUES (?,?,?,?,?,?,?,?,?,?)',
      ...DEMO_APP, '1.0');
  }
  // 舊的示範申請換成原點社會企業（奉茶行動 App）
  run(`UPDATE applications SET name = ?, name_en = ?, uni_no = ?, sector = ?, contact = ?, email = ?, provide = ?, consume = ?, intro = ? WHERE name IN ('花蓮好行旅運（示範）', '原點社會企業') AND status = 'pending'`, ...DEMO_APP);

  const credOf = (orgId) => one("SELECT * FROM credentials WHERE org_id = ? ORDER BY (status = 'valid') DESC, id DESC LIMIT 1", orgId);
  const credValid = (orgId) => !!one("SELECT id FROM credentials WHERE org_id = ? AND status = 'valid' AND (expires_at IS NULL OR expires_at > datetime('now'))", orgId);
  const curRulebook = () => (one('SELECT ver FROM rulebooks WHERE current = 1') || { ver: '1.0' }).ver;
  const vcOf = (c, o) => ({
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: `https://dataspace.tw/credentials/${credNo(c.id)}`,
    type: ['VerifiableCredential', c.type],
    issuer: ISSUER,
    validFrom: (c.issued_at || '').replace(' ', 'T') + 'Z',
    validUntil: (c.expires_at || '').replace(' ', 'T') + 'Z',
    credentialSubject: {
      id: o.did, organization: o.name, memberOf: SPACE.id, dataspace: SPACE.name,
      rulebookVersion: c.rulebook, roles: [o.can_provide ? 'provider' : null, o.can_consume ? 'consumer' : null].filter(Boolean)
    },
    credentialStatus: { type: 'BitstringStatusListEntry', statusPurpose: 'revocation', statusListIndex: String(c.id), statusListCredential: 'https://dataspace.tw/status/1' }
  });
  const credView = (c) => c && { ...c, no: credNo(c.id), valid: c.status === 'valid' && (!c.expires_at || c.expires_at > new Date().toISOString().replace('T', ' ').slice(0, 19)) };
  // 稽核狀態：雙方指紋都到且相同才算「已核對」
  const auditOf = (t) => t.status === 'running' ? 'pending' : t.status === 'done' ? (!t.sha_p || !t.sha_c ? 'pending' : t.audit === 'MATCHED' && t.sha_p === t.sha_c ? 'checked' : 'mismatch') : 'denied';

  // ---------- 總覽 ----------
  // 目錄通知：最近發布到目錄的資料（只有詮釋資料），營運台據此顯示「新」與徽章
  app.get('/api/ix/catalog-recent', ...op, (req, res) => {
    res.json(q(`SELECT a.id, a.title, a.published_at, o.name provider FROM assets a JOIN orgs o ON o.id = a.org_id
      WHERE a.status = 'published' AND a.published_at IS NOT NULL ORDER BY a.published_at DESC, a.id DESC LIMIT 20`));
  });
  app.get('/api/ix/overview', ...op, (req, res) => {
    expireContracts();
    const tx = q('SELECT status, sha_p, sha_c, audit FROM transfers');
    const au = { checked: 0, pending: 0, mismatch: 0, denied: 0 };
    for (const t of tx) au[auditOf(t)]++;
    for (const w of q('SELECT audit, digest_p, digest_c FROM stream_windows')) au[!w.digest_p || !w.digest_c ? 'pending' : w.audit === 'MATCHED' ? 'checked' : 'mismatch']++;
    res.json({
      space: SPACE, issuer: ISSUER, rulebook: curRulebook(),
      stats: {
        orgs: one('SELECT COUNT(*) c FROM orgs WHERE COALESCE(open_src, 0) = 0').c,
        valid: q('SELECT id FROM orgs WHERE COALESCE(open_src, 0) = 0').filter((o) => credValid(o.id)).length,
        apps: one("SELECT COUNT(*) c FROM applications WHERE status = 'pending'").c,
        app_names: q("SELECT name FROM applications WHERE status = 'pending' ORDER BY id").map((x) => x.name),
        assets: one("SELECT COUNT(*) c FROM assets WHERE status = 'published'").c,
        active: one("SELECT COUNT(*) c FROM contracts WHERE status = 'active'").c,
        pending: one("SELECT COUNT(*) c FROM contracts WHERE status = 'pending'").c,
        stale: one("SELECT COUNT(*) c FROM contracts c JOIN assets a ON a.id = c.asset_id WHERE c.status = 'active' AND COALESCE(c.version, 1) < COALESCE(a.version, 1)").c,
        audit: au
      },
      ledger: q('SELECT l.*, o.name org FROM ledger l LEFT JOIN orgs o ON o.id = l.org_id ORDER BY l.id DESC LIMIT 12')
    });
  });
  app.get('/api/ix/ledger', ...op, (req, res) => res.json(q('SELECT l.*, o.name org FROM ledger l LEFT JOIN orgs o ON o.id = l.org_id ORDER BY l.id DESC LIMIT 500')));

  // ---------- 參與者與會員資格 ----------
  app.get('/api/ix/participants', ...op, (req, res) => {
    res.json(q('SELECT * FROM orgs WHERE COALESCE(open_src, 0) = 0 ORDER BY id').map((o) => ({
      ...o, cred: credView(credOf(o.id)),
      assets: one("SELECT COUNT(*) c FROM assets WHERE org_id = ? AND status = 'published'", o.id).c,
      contracts: one("SELECT COUNT(*) c FROM contracts WHERE (provider_org = ? OR consumer_org = ?) AND status = 'active'", o.id, o.id).c,
      users: one('SELECT COUNT(*) c FROM users WHERE org_id = ?', o.id).c
    })));
  });
  app.post('/api/ix/participants/:id/:act', ...op, (req, res) => {
    const o = one('SELECT * FROM orgs WHERE id = ?', Number(req.params.id));
    if (!o) return res.status(404).json({ error: '找不到參與者' });
    const c = credOf(o.id), act = req.params.act, reason = String((req.body || {}).reason || '').trim().slice(0, 200);
    if (['suspend', 'revoke'].includes(act)) {
      if (!reason) return res.status(400).json({ error: '請寫下理由，會通知該組織' });
      if (!c || c.status !== 'valid') return res.status(400).json({ error: '這個組織目前沒有有效的會員憑證' });
      run("UPDATE credentials SET status = ?, reason = ?, changed_at = datetime('now') WHERE id = ?", act === 'suspend' ? 'suspended' : 'revoked', reason, c.id);
      run('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE org_id = ?)', o.id);
      log('credential', o.id, `中介層${act === 'suspend' ? '暫停' : '撤銷'} ${o.name} 的會員憑證 ${credNo(c.id)}（理由：${reason}）；該組織的連接器無法登入，資料目錄暫不顯示其資料`, credNo(c.id));
      return res.json({ ok: true });
    }
    if (act === 'restore' && c && c.status === 'suspended') {
      run("UPDATE credentials SET status = 'valid', reason = NULL, changed_at = datetime('now') WHERE id = ?", c.id);
      log('credential', o.id, `中介層恢復 ${o.name} 的會員憑證 ${credNo(c.id)}`, credNo(c.id));
      return res.json({ ok: true });
    }
    if (act === 'reissue' && (!c || c.status === 'revoked' || !credView(c).valid)) {
      const r = run("INSERT INTO credentials (org_id, space, rulebook, expires_at) VALUES (?,?,?, datetime('now', '+1 year'))", o.id, SPACE.id, curRulebook());
      log('credential', o.id, `中介層重新簽發 ${o.name} 的會員憑證 ${credNo(r.lastInsertRowid)}（規則手冊 v${curRulebook()}）`, credNo(r.lastInsertRowid));
      return res.json({ ok: true });
    }
    res.status(400).json({ error: '目前狀態無法執行這個動作' });
  });

  // ---------- 入會申請 ----------
  app.get('/api/ix/applications', ...op, (req, res) => res.json(q('SELECT * FROM applications ORDER BY (status = \'pending\') DESC, id DESC')));
  app.post('/api/ix/applications', ...op, (req, res) => {
    const b = req.body || {}, s = (v, n) => String(v || '').trim().slice(0, n);
    if (!s(b.name, 60)) return res.status(400).json({ error: '請填組織名稱' });
    if (!/^\d{8}$/.test(s(b.uni_no, 8))) return res.status(400).json({ error: '統一編號為 8 位數字' });
    if (!b.provide && !b.consume) return res.status(400).json({ error: '請至少勾選一種角色' });
    const r = run('INSERT INTO applications (name, name_en, uni_no, sector, contact, email, provide, consume, intro, rulebook) VALUES (?,?,?,?,?,?,?,?,?,?)',
      s(b.name, 60), s(b.name_en, 80), s(b.uni_no, 8), s(b.sector, 30), s(b.contact, 40), s(b.email, 80), b.provide ? 1 : 0, b.consume ? 1 : 0, s(b.intro, 200), curRulebook());
    log('join', null, `收到「${s(b.name, 60)}」的入會申請（已簽署加入協議、同意規則手冊 v${curRulebook()}）`, 'AP' + r.lastInsertRowid);
    res.json({ id: Number(r.lastInsertRowid) });
  });
  app.post('/api/ix/applications/:id/:act', ...op, (req, res) => {
    const a = one("SELECT * FROM applications WHERE id = ? AND status = 'pending'", Number(req.params.id));
    if (!a) return res.status(404).json({ error: '找不到待審的申請' });
    const b = req.body || {};
    if (req.params.act === 'reject') {
      const reason = String(b.reason || '').trim().slice(0, 200);
      if (!reason) return res.status(400).json({ error: '請寫下不核准的理由，會通知申請者' });
      run("UPDATE applications SET status = 'rejected', reason = ?, decided_at = datetime('now') WHERE id = ?", reason, a.id);
      log('join', null, `「${a.name}」的入會申請未通過（理由：${reason}）`, 'AP' + a.id);
      return res.json({ ok: true });
    }
    if (req.params.act !== 'approve') return res.status(400).json({ error: '未知動作' });
    const username = String(b.username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) return res.status(400).json({ error: '組織管理員帳號為 3–30 個英數字、點、底線或連字號' });
    if (one('SELECT id FROM users WHERE username = ?', username)) return res.status(400).json({ error: '這個帳號已經有人使用' });
    let slug = (a.name_en || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'org-' + a.id;
    while (one('SELECT id FROM orgs WHERE did = ?', didOf(slug))) slug += '-' + a.id;
    const r = run('INSERT INTO orgs (name, intro, sector, can_provide, can_consume, did, name_en, uni_no) VALUES (?,?,?,?,?,?,?,?)', a.name, a.intro || '', a.sector || '', a.provide, a.consume, didOf(slug), a.name_en || '', a.uni_no);
    const orgId = Number(r.lastInsertRowid);
    const c = run("INSERT INTO credentials (org_id, space, rulebook, expires_at) VALUES (?,?,?, datetime('now', '+1 year'))", orgId, SPACE.id, a.rulebook || curRulebook());
    const pw = genPw(username);
    const u = run("INSERT INTO users (username, name, pw, org_id, org_admin, must_change, created_at) VALUES (?,?,?,?,1,1, datetime('now'))", username, (a.contact || a.name).slice(0, 40), hashPw(pw), orgId);
    if (store && store.save) store.save(Number(u.lastInsertRowid));
    run("UPDATE applications SET status = 'approved', org_id = ?, decided_at = datetime('now') WHERE id = ?", orgId, a.id);
    log('join', orgId, `${a.name} 通過入會審查，加入${SPACE.name}；中介層簽發會員憑證 ${credNo(c.lastInsertRowid)}（規則手冊 v${a.rulebook || curRulebook()}），身分 ${didOf(slug)}`, credNo(c.lastInsertRowid));
    res.json({ ok: true, username, password: pw, did: didOf(slug), cred: credNo(c.lastInsertRowid) });
  });

  // ---------- 憑證與互認 ----------
  app.get('/api/ix/credentials', ...op, (req, res) => {
    res.json({
      issuer: ISSUER, space: SPACE,
      rows: q('SELECT c.*, o.name org, o.did, o.can_provide, o.can_consume FROM credentials c JOIN orgs o ON o.id = c.org_id ORDER BY c.id DESC').map((c) => ({ ...credView(c), vc: vcOf(c, c) })),
      trusted: q('SELECT * FROM trusted_spaces ORDER BY id')
    });
  });

  // ---------- 資料目錄（只有詮釋資料；草稿不會出現在中介層） ----------
  app.get('/api/ix/catalog', ...op, (req, res) => {
    res.json(q(`SELECT a.id, a.title, a.summary, a.category, a.freq, a.status, a.open, a.creds, a.version, a.published_at, a.policy_days, a.source, a.doc, a.schema, a.file_name, a.file_bytes, a.rows_n, a.terms, a.policy_action, a.policy_purpose, a.no_redistribute, a.fmt, a.created_at, o.name provider, o.did provider_did, o.id org_id, COALESCE(o.open_src, 0) open_src,
      (SELECT COUNT(*) FROM contracts c WHERE c.asset_id = a.id AND c.status = 'active') active
      FROM assets a JOIN orgs o ON o.id = a.org_id WHERE a.status IN ('published','hidden') ORDER BY a.status = 'published' DESC, a.id`).map((a) => ({ ...a, member: credValid(a.org_id) })));
  });

  // ---------- 契約（中介層只登錄與查驗，條件由雙方協商） ----------
  app.get('/api/ix/contracts', ...op, (req, res) => {
    expireContracts();
    res.json(q(`SELECT c.id, c.status, c.version, c.created_at, c.decided_at, c.expires_at, c.ended_at, c.renew_of, c.renew_due, c.reason, c.purpose, c.ext_id,
      a.title, COALESCE(a.version, 1) asset_version, p.name provider, u.name consumer,
      (SELECT n.id FROM contracts n WHERE n.renew_of = c.id ORDER BY n.id DESC LIMIT 1) renewed_by
      FROM contracts c JOIN assets a ON a.id = c.asset_id JOIN orgs p ON p.id = c.provider_org JOIN orgs u ON u.id = c.consumer_org ORDER BY c.id DESC`)
      .map((c) => ({ ...c, no: ctNo(c.id), version: c.version || 1, renew_of_no: c.renew_of ? ctNo(c.renew_of) : null, renewed_by_no: c.renewed_by ? ctNo(c.renewed_by) : null })));
  });

  // 契約明細：雙方、簽署當時的使用條件（ODRL）、改簽關係與傳輸紀錄
  app.get('/api/ix/contracts/:id', ...op, (req, res) => {
    const c = contractK(req.params.id);
    if (!c) return res.status(404).json({ error: '找不到這份契約' });
    const a = one('SELECT policy_action, policy_days, policy_purpose, no_redistribute, version, creds FROM assets WHERE id = ?', c.asset_id) || {};
    let terms = []; try { terms = JSON.parse(c.cterms || '[]'); } catch {}
    const k = c.status === 'active' || c.decided_at ? kOfContract(c) : null;
    const tx = q(`SELECT id, status, records, bytes, sha_p, sha_c, started_at, finished_at FROM transfers WHERE contract_id = ? ORDER BY id DESC LIMIT 50`, c.id)
      .map((t) => ({ ...t, no: txNo(t.id), check: !t.sha_p || !t.sha_c ? (t.status === 'failed' || t.status === 'denied' ? 'denied' : 'pending') : t.sha_p === t.sha_c ? 'checked' : 'mismatch' }));
    const renewedBy = one('SELECT id FROM contracts WHERE renew_of = ? ORDER BY id DESC LIMIT 1', c.id);
    const odrl = { '@context': 'http://www.w3.org/ns/odrl.jsonld', '@type': c.status === 'pending' ? 'Offer' : 'Agreement', uid: `urn:contract:${ctNo(c.id)}`,
      profile: 'https://dataspace.tw/transport/odrl-profile/v1', target: `urn:asset:${c.asset_id}`, assigner: c.provider_did, assignee: c.consumer_did,
      permission: [{ action: 'use', constraint: [
        { leftOperand: 'dateTime', operator: 'lteq', rightOperand: c.expires_at ? String(c.expires_at).slice(0, 10) : `P${a.policy_days || 30}D` },
        ...(c.purpose ? [{ leftOperand: 'purpose', operator: 'eq', rightOperand: c.purpose }] : []),
        { leftOperand: 'MembershipCredential', operator: 'eq', rightOperand: 'active' }] }],
      ...(a.no_redistribute ? { prohibition: [{ action: 'distribute' }] } : {}),
      ...(terms.length ? { duty: terms.filter((t) => t[2] && /^odrl:/.test(t[2]) && t[2] !== 'odrl:compensate').map((t) => ({ action: t[2].replace('odrl:', ''), note: `${t[0]}：${t[1]}` })) } : {}) };
    res.json({ no: ctNo(c.id), status: c.status, version: c.version || 1, asset_version: a.version || 1, title: c.title, summary: c.summary, asset_id: c.asset_id,
      provider: c.provider, provider_did: c.provider_did, consumer: c.consumer, consumer_did: c.consumer_did, purpose: c.purpose, note: c.note,
      created_at: c.created_at, decided_at: c.decided_at, expires_at: c.expires_at, ended_at: c.ended_at, reason: c.reason, reason_code: c.reason_code, renew_due: c.renew_due,
      renew_of_no: c.renew_of ? ctNo(c.renew_of) : null, renewed_by_no: renewedBy ? ctNo(renewedBy.id) : null,
      policy: { action: a.policy_action, days: a.policy_days, no_redistribute: !!a.no_redistribute }, terms, hash: k ? k.hash : null, transfers: tx, odrl });
  });

  // ---------- 交換稽核 ----------
  app.get('/api/ix/audit', ...op, (req, res) => {
    const tx = q(`SELECT t.*, c.id cid, a.title, p.name provider, u.name consumer FROM transfers t JOIN contracts c ON c.id = t.contract_id JOIN assets a ON a.id = c.asset_id
      JOIN orgs p ON p.id = c.provider_org JOIN orgs u ON u.id = c.consumer_org ORDER BY t.id DESC LIMIT 500`)
      .map((t) => ({ id: t.id, no: txNo(t.id), contract_no: ctNo(t.cid), title: t.title, provider: t.provider, consumer: t.consumer, records: t.records, bytes: t.bytes,
        sha_p: t.sha_p, sha_c: t.sha_c, status: t.status, message: t.message, at: t.finished_at || t.started_at, live: !!t.live, check: auditOf(t) }));
    const wins = q(`SELECT w.*, s.contract_id, a.title, p.name provider, u.name consumer FROM stream_windows w JOIN streams s ON s.id = w.stream_id JOIN contracts c ON c.id = s.contract_id
      JOIN assets a ON a.id = c.asset_id JOIN orgs p ON p.id = c.provider_org JOIN orgs u ON u.id = c.consumer_org ORDER BY w.id DESC LIMIT 300`)
      .map((w) => ({ ...w, contract_no: ctNo(w.contract_id), check: !w.digest_p || !w.digest_c ? 'pending' : w.audit === 'MATCHED' ? 'checked' : 'mismatch' }));
    res.json({ tx, wins });
  });

  // ---------- 規則手冊 ----------
  app.get('/api/ix/rulebook', ...op, (req, res) => res.json({ versions: q('SELECT * FROM rulebooks ORDER BY published_at DESC'), space: SPACE, issuer: ISSUER,
    members: q("SELECT rulebook, COUNT(*) n FROM credentials WHERE status = 'valid' GROUP BY rulebook") }));

  return { credValid, credOf: (id) => credView(credOf(id)), SPACE, ISSUER, credNo };
}

module.exports = { mount, SPACE, ISSUER };

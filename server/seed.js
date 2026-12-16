// 首次啟動時建立示範組織、資料與帳號；帳號密碼寫到 data/accounts.csv（只產生一次）
const fs = require('node:fs');
const path = require('node:path');
const { db, hashPw, genPw, log, didOf, DATA_DIR } = require('./db');
const { STD_TERMS } = require('./terms');

const CONFIG = process.env.ACCOUNTS_FILE || path.join(__dirname, '..', 'deploy', 'accounts.json');

function seed() {
  if (db.prepare('SELECT COUNT(*) c FROM orgs').get().c > 0) return false;
  const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  const rows = [['組織', '角色', '姓名', '帳號', '密碼']];
  const orgIds = {};
  for (const o of cfg.orgs) {
    const r = db.prepare('INSERT INTO orgs (name, intro, sector, can_provide, can_consume, did, name_en) VALUES (?,?,?,?,?,?,?)')
      .run(o.name, o.intro || '', o.sector || '', o.provide ? 1 : 0, o.consume ? 1 : 0, didOf(o.slug), o.name_en || '');
    orgIds[o.slug] = Number(r.lastInsertRowid);
    log('join', orgIds[o.slug], `${o.name} 加入資料空間，取得身分 ${didOf(o.slug)}`);
    for (const a of o.assets || []) {
      const ar = db.prepare(`INSERT INTO assets (org_id, title, summary, category, source, freq, policy_action, policy_days, policy_purpose, auto_approve, published_at)
        VALUES (?,?,?,?,?,?,?,?,?,?, datetime('now'))`).run(orgIds[o.slug], a.title, a.summary, a.category, a.source, a.freq, a.action || '僅限下載', a.days || 30, a.purpose || '', a.auto ? 1 : 0);
      if (a.open) db.prepare('UPDATE assets SET open = 1, api_url = ? WHERE id = ?').run(a.api_url || '', ar.lastInsertRowid);
      db.prepare('UPDATE assets SET creds = ?, terms = ? WHERE id = ?').run(JSON.stringify(a.creds || ['MembershipCredential']),
        JSON.stringify(a.terms || STD_TERMS('導航與路況提示、交通管理與規劃')), ar.lastInsertRowid);
      log('publish', orgIds[o.slug], `${o.name} 發布「${a.title}」到資料目錄（只記錄詮釋資料）`, 'A' + ar.lastInsertRowid);
    }
  }
  // 帳號放在組織建好之後，才能指定 alt（另一個網站登入時代表的組織）
  for (const o of cfg.orgs) {
    for (const u of o.users || []) {
      const pw = u.password || genPw(u.username);
      const altSlugs = u.alts || (u.alt ? [u.alt] : []);
      const altIds = altSlugs.map((x) => orgIds[x]).filter(Boolean);
      db.prepare("INSERT INTO users (username, name, pw, org_id, alt_org, alts, org_admin, must_change, created_at) VALUES (?,?,?,?,?,?,?,?, datetime('now'))").run(u.username, u.name, hashPw(pw), orgIds[o.slug], altIds[0] || null, JSON.stringify(altIds), u.admin ? 1 : 0, process.env.DATABASE_URL ? 1 : 0);
      const altN = altSlugs.map((x) => (cfg.orgs.find((y) => y.slug === x) || {}).name).filter(Boolean);
      rows.push([o.name + (altN.length ? `（可切換：${altN.join('、')}）` : ''), u.admin ? '參與者（提供＋使用）・組織管理員' : '參與者（提供＋使用）', u.name, u.username, pw]);
    }
  }
  for (const u of cfg.admins || []) {
    const pw = u.password || genPw(u.username);
    db.prepare('INSERT INTO users (username, name, pw, is_admin) VALUES (?,?,?,1)').run(u.username, u.name, hashPw(pw));
    rows.push(['資料空間營運（中介層）', '營運者', u.name, u.username, pw]);
  }
  const csv = '﻿' + rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n';
  fs.writeFileSync(path.join(DATA_DIR, 'accounts.csv'), csv, { mode: 0o600 });
  console.log(`[seed] 已建立 ${cfg.orgs.length} 個組織，帳號密碼在 ${path.join(DATA_DIR, 'accounts.csv')}`);
  return true;
}

module.exports = { seed };

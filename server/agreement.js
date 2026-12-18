// 契約成立後，依契約內容填入《資料共享協議》Word 樣板。
// 樣板不放在程式碼庫裡：由 CONTRACT_TEMPLATE 指定檔案路徑（預設 Render 私密檔 /etc/secrets/contract-template.docx，內容可為 docx 本身或其 base64 文字）。
// 樣板中標示「由機制自動帶入資訊」的欄位，依出現順序逐一填入。
const fs = require('node:fs');
const crypto = require('node:crypto');
const JSZip = require('jszip');

const TEMPLATE = process.env.CONTRACT_TEMPLATE || '/etc/secrets/contract-template.docx';
const available = () => { try { return fs.statSync(TEMPLATE).isFile(); } catch { return false; } };

const PH = /\[[^\[\]]*\](?:（機制自動帶入資訊）)?/g; // [ 由機制自動帶入資訊 ]、[ 得/不得 ]（機制自動帶入資訊）
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// 依契約與資料集，整理出樣板各段要填的值（陣列順序＝該段落中欄位出現的順序）
function fields(k) {
  const t = Object.fromEntries((k.terms || []).map(([l, v]) => [l, v]));
  const allow = (k.terms || []).filter(([, v]) => /^允許/.test(v)).map(([l, v]) => `${l}：${v}`);
  const deny = (k.terms || []).filter(([, v]) => /禁止|不得|須事先/.test(v)).map(([l, v]) => `${l}：${v}`);
  const del = /(\d+)\s*天/.exec(t['保留期限'] || '');
  const ai = t['AI 產出物'];
  return [
    { key: '資料空間名稱', v: [k.space] },
    { key: '資料提供者：', v: [k.provider] },
    { key: '資料使用者：', v: [k.consumer] },
    { key: '本協議適用於甲方', v: [k.space.replace(/資料空間$/, ''), k.no] },
    { key: '關於資料交換之', v: [k.no] },
    { key: '乙方[', v: ['得'] },
    { key: '經甲方通知限期於', v: ['30'] },
    { key: '授權終止或屆滿後', v: [del ? del[1] : '30'] },
    { key: '保密義務於本協議', v: ['3'] },
    { key: '自一方以書面通知', v: ['30', '臺北'] },
    { key: '資料提供者：', v: [`${k.provider}（${k.provider_did}）`] },
    { key: '資料使用者：', v: [`${k.consumer}（${k.consumer_did}）`] },
    { key: '編號：', v: [k.no] },
    { key: '雜湊值', v: [k.hash] },
    { key: '簽約時間', v: [k.signed_at] },
    { key: '資料名稱：', v: [k.title] },
    { key: '資料描述：', v: [k.summary || '—'] },
    { key: '資料結構標準', v: [k.schema || '依提供者連接器所提供之欄位定義'] },
    { key: '授權起訖期間', v: [k.from, k.to] },
    { key: '使用目的：', v: [k.purpose || t['使用目的'] || '—'] },
    { key: '使用對象：', v: [k.consumer] },
    { key: '使用地域：', v: [t['處理地點'] || '不限'] },
    { key: '', v: [allow.join('；') || '依契約條件使用'] },
    { key: '', v: [deny.join('；') || '無'] },
    { key: '', v: [ai ? `AI 產出物：${ai}` : '依雙方約定，如無約定依相關法令'] },
    { key: '', v: [(k.terms || []).filter(([l]) => !['使用目的', '處理地點'].includes(l) && !/AI/.test(l)).map(([l, v]) => `${l}：${v}`).join('；') || '無'] }
  ];
}

async function build(k) {
  let raw = fs.readFileSync(TEMPLATE);
  if (raw.subarray(0, 2).toString() !== 'PK') raw = Buffer.from(raw.toString().replace(/\s+/g, ''), 'base64'); // 私密檔也可以存 base64 文字
  const zip = await JSZip.loadAsync(raw);
  let xml = await zip.file('word/document.xml').async('string');
  const plan = fields(k);
  let pi = 0;
  xml = xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
    const texts = [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)];
    const full = unesc(texts.map((m) => m[1]).join(''));
    if (!/機制/.test(full) || pi >= plan.length) return p;
    // 找到下一個符合段落開頭文字的填寫計畫
    let idx = plan.findIndex((x, i) => i >= pi && (x.key === '' ? /^\s*\[/.test(full) : full.includes(x.key)));
    if (idx < 0) return p;
    const vals = plan[idx].v; pi = idx + 1;
    let n = 0;
    const out = full.replace(PH, (m) => (/機制|得\/不得/.test(m) ? String(vals[Math.min(n++, vals.length - 1)] ?? '').replace(/[。．.]\s*$/, '') : m));
    // 整段文字放進第一個文字節點，其餘清空（保留段落與第一段字型格式）
    let first = true;
    p = p.replace(/<w:highlight [^>]*\/>/g, '').replace(/<w:rPr>([\s\S]*?)<\/w:rPr>/g, (m, r) => '<w:rPr>' + r.replace(/<w:shd [^>]*\/>/g, '') + '</w:rPr>');
    return p.replace(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g, () => {
      if (!first) return '<w:t></w:t>';
      first = false;
      return `<w:t xml:space="preserve">${esc(out)}</w:t>`;
    });
  });
  zip.file('word/document.xml', xml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// 契約內容的雜湊值：雙方、資料集、條件與起訖時間，任何一項改變都會不同
const hashOf = (k) => crypto.createHash('sha256').update(JSON.stringify([k.no, k.provider_did, k.consumer_did, k.title, k.from, k.to, k.purpose, k.terms])).digest('hex');

// 12/16 會前會：協議改提供可列印成 PDF 的版本，加浮水印（下載者、時間）與雜湊值，降低被竄改、否認的風險。
// 從填好的 Word 取出段落，轉成簡單的 HTML；瀏覽器開啟後直接進入列印（另存 PDF）。
async function html(k, wm) {
  const zip = await JSZip.loadAsync(await build(k));
  const xml = await zip.file('word/document.xml').async('string');
  const out = [];
  for (const p of xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []) {
    const t = unesc([...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''));
    if (!t.trim()) { out.push('<div class="sp"></div>'); continue; }
    const style = (p.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || '';
    const big = /Title|Heading1|^1$|標題/i.test(style) || (/<w:b\/>|<w:b w:val="(1|true)"\/>/.test(p) && t.length <= 40);
    out.push(big ? `<h3>${esc(t)}</h3>` : `<p>${esc(t)}</p>`);
  }
  const body = out.join('\n').replace(/(<div class="sp"><\/div>\n?){2,}/g, '<div class="sp"></div>');
  const docHash = crypto.createHash('sha256').update(body).digest('hex');
  const mark = esc(wm.text);
  const tiles = Array.from({ length: 24 }, () => `<span>${mark}</span>`).join('');
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(wm.file)}</title><style>
  @page{size:A4;margin:18mm 16mm 20mm}
  body{font-family:"Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif;font-size:11.5pt;line-height:1.7;color:#111;margin:0}
  .wrap{max-width:180mm;margin:0 auto;padding:12mm 0;position:relative}
  h3{font-size:13pt;margin:14px 0 6px} p{margin:0 0 4px;text-align:justify} .sp{height:8px}
  .wm{position:fixed;inset:0;pointer-events:none;display:flex;flex-wrap:wrap;gap:70px 90px;align-content:flex-start;padding:40px;transform:rotate(-24deg) scale(1.4);opacity:.09;font-size:15pt;z-index:0;color:#000}
  .wm span{white-space:nowrap}
  .draft{border:2px solid #B45309;color:#B45309;padding:8px 12px;border-radius:8px;margin-bottom:14px;font-weight:700}
  .foot{margin-top:24px;border-top:1px solid #999;padding-top:10px;font-size:9.5pt;color:#333;word-break:break-all}
  .bar{position:sticky;top:0;background:#F1F5F9;padding:10px 14px;font:14px sans-serif;display:flex;gap:12px;align-items:center;z-index:2}
  .bar button{font:inherit;padding:6px 14px;border-radius:8px;border:0;background:#0E7490;color:#fff;cursor:pointer}
  @media print{.bar{display:none}.wrap{padding:0}}
  </style></head><body>
  <div class="bar"><b>${esc(wm.file)}</b><span>按「列印」，目的地選「另存為 PDF」即可下載。</span><button onclick="print()">列印／另存 PDF</button></div>
  <div class="wm" aria-hidden="true">${tiles}</div>
  <div class="wrap">${wm.draft ? `<div class="draft">${esc(wm.draft)}</div>` : ''}${body}
  <div class="foot">契約內容雜湊值（SHA-256，雙方、資料集、條件與起訖時間）：${esc(k.hash)}<br>本文件雜湊值（SHA-256）：${docHash}<br>${mark}<br>電子協議為準：本文件為系統依契約內容自動產生之副本；如與另行用印之紙本有出入，以資料空間留存之電子協議為準。</div></div>
  <script>addEventListener('load',()=>setTimeout(()=>print(),400))</script></body></html>`;
}


// 12/18：改用承辦科／TTC 的制式 Word 樣板原樣排版（瀏覽器以 docx-preview 呈現 Word 版面），再列印另存 PDF
async function htmlWord(k, wm, base) {
  const buf = await build(k);
  const b64 = buf.toString('base64');
  // 依樣板本身的字型與頁邊界列印：中文字型（例如標楷體）、西文字型（例如 Times New Roman）、上下左右邊界
  const xml = await (await JSZip.loadAsync(buf)).file('word/document.xml').async('string');
  const fonts = {}; for (const m of xml.matchAll(/<w:rFonts [^>]*w:ascii="([^"]+)"[^>]*w:eastAsia="([^"]+)"/g)) fonts[m[1] + '|' + m[2]] = (fonts[m[1] + '|' + m[2]] || 0) + 1;
  const [latin, cjk] = (Object.entries(fonts).sort((a, b) => b[1] - a[1])[0] || ['Times New Roman|標楷體'])[0].split('|');
  const kai = /標楷體|DFKai/i.test(cjk) ? ', "DFKai-SB", "BiauKai", "TW-Kai"' : '';
  const ff = `"${latin}", "${cjk}"${kai}, serif`;
  const mg = (xml.match(/<w:pgMar ([^>]+)\/>/) || [])[1] || '';
  const tw = (n, d) => { const v = Number((mg.match(new RegExp('w:' + n + '="(-?\\d+)"')) || [])[1]); return ((Number.isFinite(v) ? v : d) / 1440 * 25.4).toFixed(1) + 'mm'; };
  const margin = `${tw('top', 1440)} ${tw('right', 1800)} ${tw('bottom', 1440)} ${tw('left', 1800)}`;
  const docHash = crypto.createHash('sha256').update(buf).digest('hex');
  const mark = esc(wm.text);
  const tiles = Array.from({ length: 120 }, () => `<span>${mark}</span>`).join('');
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(wm.file)}</title><style>
  @page{size:A4;margin:${margin}}
  body{margin:0;background:#E2E8F0;font-family:"Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif}
  .bar{position:sticky;top:0;background:#F1F5F9;padding:10px 14px;font:14px sans-serif;display:flex;gap:12px;align-items:center;z-index:5;border-bottom:1px solid #CBD5E1}
  .bar button{font:inherit;padding:6px 14px;border-radius:8px;border:0;background:#0E7490;color:#fff;cursor:pointer}
  #doc .docx-wrapper{background:transparent;padding:20px 0}
  #doc section.docx, #doc section.docx *{font-family:${ff} !important}
  #doc section.docx{position:relative;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.15);margin-bottom:20px}
  .wmx{position:fixed;inset:-30%;pointer-events:none;display:flex;flex-wrap:wrap;gap:70px 90px;align-content:flex-start;transform:rotate(-24deg);opacity:.08;font-size:14pt;z-index:3;color:#000}
  .wmx span{white-space:nowrap}
  .wm span{white-space:nowrap}
  .foot{max-width:210mm;margin:0 auto 30px;background:#fff;padding:12px 20mm;font-size:9pt;color:#333;word-break:break-all;box-sizing:border-box}
  .err{max-width:600px;margin:40px auto;color:#B91C1C;font:15px sans-serif}
  @media print{body{background:#fff}.bar{display:none}#doc .docx-wrapper{padding:0;display:block}#doc section.docx{box-shadow:none;margin:0!important;padding:0!important;width:auto!important;min-height:0!important;overflow:visible}.foot{padding:6mm 0 0;max-width:none;font-family:${ff}}}
  </style></head><body>
  <div class="bar"><b>${esc(wm.file)}</b><span>依制式 Word 樣板排版。按「列印」，目的地選「另存為 PDF」即可下載。</span><button onclick="print()">列印／另存 PDF</button></div>
  <div class="wmx" aria-hidden="true">${tiles}</div>
  <div id="doc"></div>
  <div class="foot">契約內容雜湊值（SHA-256，雙方、資料集、條件與起訖時間）：${esc(k.hash)}<br>Word 原檔雜湊值（SHA-256）：${docHash}<br>${mark}<br>電子協議為準：本文件為系統依契約內容自動產生之副本。</div>
  <script src="${base}/vendor/jszip.min.js"></script><script src="${base}/vendor/docx-preview.min.js"></script>
  <script>
  (async()=>{try{const b=Uint8Array.from(atob('${b64}'),c=>c.charCodeAt(0));
    await docx.renderAsync(b,document.getElementById('doc'),null,{className:'docx',inWrapper:true,ignoreWidth:false,ignoreHeight:false,breakPages:true,renderHeaders:true,renderFooters:true,useBase64URL:true});
    setTimeout(()=>print(),600);
  }catch(e){document.getElementById('doc').innerHTML='<div class="err">Word 樣板無法顯示：'+e.message+'</div>';}})();
  </script></body></html>`;
}

module.exports = { available, build, hashOf, html, htmlWord };

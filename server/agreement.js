// 合約成立後，依合約內容填入《資料共享協議》Word 樣板。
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

// 依合約與資料集，整理出樣板各段要填的值（陣列順序＝該段落中欄位出現的順序）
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
    { key: '', v: [allow.join('；') || '依合約條件使用'] },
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

// 合約內容的雜湊值：雙方、資料集、條件與起訖時間，任何一項改變都會不同
const hashOf = (k) => crypto.createHash('sha256').update(JSON.stringify([k.no, k.provider_did, k.consumer_did, k.title, k.from, k.to, k.purpose, k.terms])).digest('hex');

module.exports = { available, build, hashOf };

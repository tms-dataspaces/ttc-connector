// 文件（PDF、Word）詮釋資料草稿：在使用者自己的瀏覽器解析，檔案不離開提供者的電腦。
// 擷取：標題、摘要、關鍵字、作者、建立日期、頁數、字數、語言、章節標題；欄位對應 DCAT（dct:title、dct:description、dcat:keyword…）。
const BASE = new URL('.', import.meta.url).href;
async function getJSZip() {
  if (globalThis.JSZip) return globalThis.JSZip;
  await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = BASE + 'vendor/jszip.min.js'; sc.onload = ok; sc.onerror = () => no(new Error('解析元件載入失敗')); document.head.appendChild(sc); });
  return globalThis.JSZip;
}

const STOP = new Set(['資料', '本協議', '本規範', '我們', '以及', '可以', '進行', '相關', '其中', '本案', '如下', '包括', '因此', '透過', '提供', '使用', '應該', '需要', '是否', '並且', '或是', '所有', '這些', '一個', '已經', '目前', '如果', '以下', '以上', '說明', '內容', '辦理', '有關', '其他', '依據', '部分', '方面', '之間', '每一', '並於', '於本', '之規', '規定', '條款', '甲方', '乙方', '雙方', '應依', 'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'will', 'shall', 'which', 'have', 'has', 'not', 'into', 'its', 'their', 'can', 'may', 'all', 'any', 'such', 'other', 'than', 'also']);
const clean = (s) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();

function keywords(text, n = 8) {
  // 不需字典的中文關鍵詞：統計 2–8 字片段，只保留「最長的高頻片段」（較長片段出現次數接近時，捨棄被包含的短片段）
  const cnt = new Map();
  const runs = text.match(/[一-鿿]{2,}/g) || [];
  for (const run of runs) for (let L = 2; L <= 8; L++) for (let i = 0; i + L <= run.length; i++) { const k = run.slice(i, i + L); cnt.set(k, (cnt.get(k) || 0) + 1); }
  const EDGE = /^[的與及或和在為於之等並且而也就都將已被對由從以其此該各本每]|[的與及或和在為於之等並且而也就都將已被對由從以其此該各每應得可]$/;
  const cand = [...cnt.entries()].filter(([k, c]) => c >= 3 && !STOP.has(k) && !EDGE.test(k));
  const keep = cand.filter(([k, c]) => {
    for (const ch of ['L', 'R']) {
      // 若有更長的片段幾乎總是跟它一起出現，代表它只是較長詞的一部分
      for (const [k2, c2] of cnt) if (k2.length === k.length + 1 && (ch === 'L' ? k2.endsWith(k) : k2.startsWith(k)) && c2 >= c * 0.75) return false;
    }
    return true;
  });
  const en = new Map();
  for (const w of text.match(/\b[A-Za-z][A-Za-z0-9-]{2,}\b/g) || []) { const k = w.length <= 6 && w === w.toUpperCase() ? w : w.toLowerCase(); if (!STOP.has(k)) en.set(k, (en.get(k) || 0) + 1); }
  const all = [...keep.map(([k, c]) => [k, c * Math.min(k.length, 5)]), ...[...en].filter(([, c]) => c >= 3).map(([k, c]) => [k, c * 3])].sort((a, b) => b[1] - a[1]);
  const out = [];
  for (const [k] of all) { if (out.some((o) => o.includes(k) || k.includes(o))) continue; out.push(k); if (out.length >= n) break; }
  return out;
}
// 12/16 會前會：只取完整句子，不再截斷成「…」；取不到好句子就留空，讓提供者自己寫
function summaryOf(paras, title) {
  const body = paras.filter((p) => p.length >= 30 && p !== title && !/^(目\s*錄|contents|table of contents)/i.test(p) && !/\.{4,}|…{2,}/.test(p));
  const sents = [];
  for (const p of body) {
    for (const x of p.match(/[^。！？!?]*[。！？!?]|[^.]*[A-Za-z)][.](?=\s|$)/g) || []) {
      const t = x.trim().replace(/^.*(?:^|[\s）)])(?:\d{1,2}[.、]|[（(]\d{1,2}[)）])\s*(?=\S)/, '').replace(/^[–\-•·]\s*/, ''); // 去掉前面黏著的章節標題與編號
      if (t.length < 15 || t.length > 150) continue;
      if (/[｜|•▪►]/.test(t) || (t.match(/[一-鿿]/g) || []).length > 10 && (t.match(/\s/g) || []).length > 3) continue; // 投影片標題、項目符號拼起來的不算句子
      if (/^(圖|表|附件|附錄|註|資料來源|Figure|Table|Source)\s*[\d一二三四五六七八九十:：]/i.test(t)) continue;
      if (/^[\s\d.、()（）一二三四五六七八九十第章節條]+/.test(t) && t.length < 25) continue;
      sents.push(t);
    }
    if (sents.join('').length >= 60) break;
  }
  let s = '';
  for (const t of sents) { if ((s + t).length > 200) break; s += (s && /[A-Za-z.]$/.test(s) ? ' ' : '') + t; if (s.length >= 60) break; }
  return s;
}
const lang = (t) => { const cjk = (t.match(/[一-鿿]/g) || []).length, lat = (t.match(/[A-Za-z]/g) || []).length; return cjk > lat / 3 ? '中文（zh-TW）' : '英文（en）'; };
const words = (t) => (t.match(/[一-鿿]/g) || []).length + (t.match(/[A-Za-z0-9]+/g) || []).length;

async function fromDocx(buf) {
  const zip = await (await getJSZip()).loadAsync(buf);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) throw new Error('不是有效的 Word（.docx）檔');
  const core = (await zip.file('docProps/core.xml')?.async('string')) || '';
  const app = (await zip.file('docProps/app.xml')?.async('string')) || '';
  const tag = (x, t) => clean((x.match(new RegExp(`<${t}[^>]*>([^<]*)</${t}>`)) || [])[1] || '');
  const paras = [], heads = [];
  for (const p of xml.split(/<\/w:p>/)) {
    const t = clean((p.match(/<w:t[^>]*>[^<]*<\/w:t>/g) || []).map((x) => x.replace(/<[^>]+>/g, '')).join(''));
    if (!t) continue;
    paras.push(t);
    const style = (p.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || '';
    if (/^(Title|Heading[1-2]|[1-2]|標題)/i.test(style) && t.length <= 60) heads.push({ t, title: /Title/i.test(style) });
  }
  const firstHead = heads.length ? paras.indexOf(heads[0].t) : paras.length;
  const lead = paras.slice(0, Math.max(1, firstHead)).find((p) => p.length >= 4 && p.length <= 60);
  const title = tag(core, 'dc:title') || (heads.find((h) => h.title) || {}).t || lead || (heads[0] || {}).t || '';
  return { format: 'Word（.docx）', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', title, author: tag(core, 'dc:creator'),
    created: tag(core, 'dcterms:created').slice(0, 10), pages: Number(tag(app, 'Pages')) || null, paras, heads: heads.map((h) => h.t) };
}
async function fromPdf(buf) {
  const { getDocumentProxy, extractText, getMeta, definePDFJSModule } = await import(BASE + 'vendor/unpdf/index.mjs');
  await definePDFJSModule(() => import(BASE + 'vendor/unpdf/pdfjs.mjs'));
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  let info = {}; try { info = (await getMeta(pdf)).info || {}; } catch { /* 無詮釋資料 */ }
  const lines = text.flatMap((pg) => String(pg).split(/\n+/)).map(clean).filter(Boolean);
  // PDF 的換行多半是版面換行：把短行接成段落
  const paras = []; let cur = '';
  for (const l of lines) { cur += (cur && /[A-Za-z0-9]$/.test(cur) && /^[A-Za-z0-9]/.test(l) ? ' ' : '') + l; if (/[。．.!?！？：:]$/.test(l) || l.length < 20) { paras.push(cur); cur = ''; } }
  if (cur) paras.push(cur);
  const d = String(info.CreationDate || '').match(/D:(\d{4})(\d{2})(\d{2})/);
  const title = clean(info.Title) && !/^(untitled|microsoft word|無標題)/i.test(info.Title) ? clean(info.Title) : (lines.find((l) => l.length >= 4 && l.length <= 60) || '');
  const heads = lines.filter((l) => l.length <= 40 && /^(第[一二三四五六七八九十\d]+[章節條]|[一二三四五六七八九十]+、|\d+(\.\d+)?\s+\S)/.test(l)).slice(0, 12);
  return { format: 'PDF', mime: 'application/pdf', title, author: clean(info.Author), created: d ? `${d[1]}-${d[2]}-${d[3]}` : '', pages: totalPages, paras, heads };
}

async function draft(buf, name) {
  const ext = (String(name).match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  if (ext === 'doc') throw new Error('舊版 Word（.doc）不支援，請另存成 .docx 再上傳');
  const r = ext === 'pdf' ? await fromPdf(buf) : ext === 'docx' ? await fromDocx(buf) : null;
  if (!r) throw new Error('只支援 PDF 或 Word（.docx）');
  const text = r.paras.join('\n');
  if (text.replace(/\s/g, '').length < 20) throw new Error('讀不到文字，可能是掃描影像檔（需要先做文字辨識）');
  return { format: r.format, mime: r.mime, title: clean(r.title).slice(0, 60) || String(name).replace(/\.[^.]+$/, '').slice(0, 60),
    summary: summaryOf(r.paras, r.title), keywords: keywords(text), author: r.author || '', created: r.created || '', pages: r.pages,
    words: words(text), language: lang(text), headings: [...new Set(r.heads)].slice(0, 10), preview: r.paras.slice(0, 40).map((p) => p.slice(0, 300)) };
}
export { draft };

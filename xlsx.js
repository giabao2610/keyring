/* Đọc và ghi tệp .xlsx (thực chất là tệp zip chứa XML), chỉ phần cần dùng: tên trang tính và giá trị ô.
   Công thức thì lấy kết quả đã tính sẵn trong tệp. Tệp do người dùng chọn là dữ liệu lạ: mọi thứ đọc ra
   chỉ là chữ và số, giao diện phải hiện bằng textContent. */

/* ===== Đọc ===== */
const NOT_XLSX = 'Tệp này không phải Excel (.xlsx).';
const MAX_BYTES = 50e6; // chặn tệp nén bung ra quá lớn

async function inflate(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { reader.cancel(); throw new Error('Tệp Excel quá lớn.'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/* Trả về hàm lấy nội dung chữ của một tệp trong zip ('' nếu không có). */
function unzip(buffer) {
  const v = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error(NOT_XLSX);
  const files = new Map();
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, p + 46, nameLen));
    files.set(name, { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async name => {
    const f = files.get(name);
    if (!f) return '';
    const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const bytes = new Uint8Array(buffer, start, f.size);
    return new TextDecoder().decode(f.method === 0 ? bytes : await inflate(bytes));
  };
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescapeXml = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name] ?? all));

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? unescapeXml(m[1]) : null;
};

/* Ghép mọi đoạn <t> (chữ có định dạng bị cắt thành nhiều đoạn), bỏ phần phiên âm <rPh>. */
const textOf = xml => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
  .map(m => unescapeXml(m[1])).join('');

const columnOf = ref => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function cellValue(tag, body, strings) {
  const type = attr(tag, 't');
  if (type === 'inlineStr') return textOf(body);
  const raw = body.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1];
  if (raw === undefined || type === 'e') return null;
  if (type === 's') return strings[Number(raw)] ?? null;
  if (type === 'str') return unescapeXml(raw);
  return Number(raw);
}

function readRows(xml, strings) {
  const rows = [];
  for (const [, rowTag, rowBody] of xml.matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const at = Number(attr(rowTag ?? '', 'r') ?? rows.length + 1) - 1;
    if (at > 20000) break;
    while (rows.length <= at) rows.push([]);
    for (const [, tag, body] of (rowBody ?? '').matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(tag ?? '', 'r');
      const col = ref ? columnOf(ref) : rows[at].length;
      if (col < 200) rows[at][col] = cellValue(tag ?? '', body ?? '', strings);
    }
  }
  const width = Math.max(0, ...rows.map(r => r.length));
  return rows.map(r => Array.from({ length: width }, (_, i) => r[i] ?? null));
}

/* Trả về [{ name, rows }]: mỗi hàng là mảng ô, ô là số, chữ hoặc null. */
export async function readXlsx(buffer) {
  const file = unzip(buffer);
  const book = await file('xl/workbook.xml');
  if (!book) throw new Error(NOT_XLSX);
  const targets = new Map([...(await file('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s[^>]*>/g)]
    .map(([tag]) => [attr(tag, 'Id'), attr(tag, 'Target')]));
  const strings = [...(await file('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1]));
  const out = [];
  for (const [tag] of book.matchAll(/<sheet\s[^>]*>/g)) {
    const target = targets.get(attr(tag, 'r:id')) ?? '';
    const xml = await file(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    if (xml) out.push({ name: attr(tag, 'name') ?? '', rows: readRows(xml, strings) });
  }
  return out;
}

/* ===== CSV ===== */
export function parseCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const comma = s.split('\n', 1)[0];
  const sep = [',', ';', '\t'].reduce((a, b) => (comma.split(b).length > comma.split(a).length ? b : a));
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === sep || ch === '\n') {
      rows.at(-1).push(cell);
      cell = '';
      if (ch === '\n') rows.push([]);
    } else cell += ch;
  }
  rows.at(-1).push(cell);
  return rows;
}

/* ===== Ghi ===== */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc32 = bytes => ~bytes.reduce((c, b) => CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8), -1) >>> 0;

/* Zip không nén: tệp của một dãy trọ chỉ vài chục KB. */
function zip(files) {
  const enc = new TextEncoder();
  const parts = [], index = [];
  let at = 0;
  const header = (size, fields) => {
    const v = new DataView(new ArrayBuffer(size));
    for (const [pos, len, value] of fields) v[`setUint${len}`](pos, value, true);
    return new Uint8Array(v.buffer);
  };
  for (const [path, text] of files) {
    const name = enc.encode(path), body = enc.encode(text), crc = crc32(body);
    // 0x0800: tên tệp là UTF-8. 0x5821: ngày 1/1/2024, định dạng zip bắt buộc phải có ngày.
    const common = [[0, 16, 20], [2, 16, 0x0800], [8, 16, 0x5821], [10, 32, crc], [14, 32, body.length], [18, 32, body.length], [22, 16, name.length]];
    parts.push(header(30, [[0, 32, 0x04034b50], ...common.map(([p, l, x]) => [p + 4, l, x])]), name, body);
    index.push(header(46, [[0, 32, 0x02014b50], [4, 16, 20], ...common.map(([p, l, x]) => [p + 6, l, x]), [42, 32, at]]), name);
    at += 30 + name.length + body.length;
  }
  const size = index.reduce((n, x) => n + x.length, 0);
  parts.push(...index, header(22, [[0, 32, 0x06054b50], [8, 16, files.length], [10, 16, files.length], [12, 32, size], [16, 32, at]]));
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let p = 0;
  for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}

const escapeXml = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

const columnName = i => (i >= 26 ? columnName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';

const STYLES = `${XML}<styleSheet xmlns="${MAIN}">`
  + '<fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FFE0DAEA"/></patternFill></fill></fills>'
  + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
  + '<cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="3" applyNumberFormat="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/* Hàng đầu là tiêu đề (đậm, đứng yên khi cuộn). money: chỉ số các cột hiện dấu phân cách hàng nghìn. */
function sheetXml({ rows, money = [] }) {
  const width = Math.max(1, ...rows.map(r => r.length));
  const cell = (value, r, c) => {
    if (value == null || value === '') return '';
    const style = r === 0 ? 1 : money.includes(c) ? 2 : 0;
    const open = `<c r="${columnName(c)}${r + 1}" s="${style}"`;
    return typeof value === 'number'
      ? `${open}><v>${value}</v></c>`
      : `${open} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  };
  return `${XML}<worksheet xmlns="${MAIN}">`
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols><col min="1" max="${width}" width="13" customWidth="1"/></cols>`
    + `<sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`;
}

/* sheets: [{ name, rows, money? }]. Trả về nội dung tệp .xlsx. */
export function writeXlsx(sheets) {
  const list = f => sheets.map((s, i) => f(s, i + 1)).join('');
  return zip([
    ['[Content_Types].xml', `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list((_, n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)}</Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${list((s, n) => `<sheet name="${escapeXml(s.name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${PKG}/relationships">${list((_, n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}

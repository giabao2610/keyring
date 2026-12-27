/* Bảng tính Google giả, đủ để chạy đoạn mã Apps Script của app mà không cần Google. */
import vm from 'node:vm';

/* Ô được hiểu như khi gõ tay: dấu nháy đơn ở đầu là chữ, "=" là công thức, "1-10" thành ngày. */
function typed(v) {
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);
  if (/^[=+]/.test(v)) return { formula: v };
  if (/^\d{1,2}[-/]\d{1,2}([-/]\d{2,4})?$/.test(v)) return { date: v };
  return /^\d+$/.test(v) ? Number(v) : v;
}

class Sheet {
  constructor(name, cells = [], rows = 1000, cols = 26) { Object.assign(this, { name, cells, rows, cols, frozen: 0, formats: {} }); }
  getName() { return this.name; }
  getMaxRows() { return this.rows; }
  getMaxColumns() { return this.cols; }
  insertRowsAfter(at, n) { this.rows += n; }
  insertColumnsAfter(at, n) { this.cols += n; }
  clearContents() { this.cells = []; }
  setFrozenRows(n) { this.frozen = n; }
  getRange(r, c, h = 1, w = 1) {
    if (r < 1 || c < 1 || r + h - 1 > this.rows || c + w - 1 > this.cols) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    const range = {
      setValues: values => {
        if (values.length !== h || values.some(row => row.length !== w)) throw new Error('The number of rows or columns in the data does not match the range.');
        values.forEach((row, i) => { (this.cells[r - 1 + i] ??= [])[c - 1] = undefined; row.forEach((v, j) => { this.cells[r - 1 + i][c - 1 + j] = typed(v); }); });
        return range;
      },
      setNumberFormat: f => { this.formats[c] = f; return range; },
      setFontWeight: () => range,
    };
    return range;
  }
}

/* sheets: { tên trang: các dòng }. Trả về { sheets, post(body) }, post giống lúc app gọi link ứng dụng web. */
export function fakeGoogle(script, start = {}) {
  const sheets = Object.entries(start).map(([n, cells]) => new Sheet(n, cells));
  const book = {
    getSheetByName: n => sheets.find(s => s.name === n) ?? null,
    getNumSheets: () => sheets.length,
    insertSheet: (n, at) => { const s = new Sheet(n); sheets.splice(at, 0, s); return s; },
  };
  const box = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => book },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ text, setMimeType() { return this; } }) },
  });
  vm.runInContext(script, box);
  return { sheets, post: body => { box.e = { postData: { contents: body } }; return vm.runInContext('doPost(e)', box).text; } };
}

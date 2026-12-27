/* Chép sổ lên Google Trang tính, một chiều từ app sang Google.
   Không có server và không đăng nhập trong app: chủ trọ dán SCRIPT vào bảng tính của mình (Tiện ích → Apps Script),
   triển khai thành ứng dụng web, rồi dán link của nó vào app. */
import { monthTable, tabName, MONEY_COLUMNS } from './sheet.js';
import { monthKeys } from './ledger.js';

/* localStorage[GOOGLE_KEY] = { url, at, error, sent }: link ứng dụng web, lần gửi được gần nhất (ms), lỗi của lần gửi vừa rồi,
   và dấu của từng tháng đã gửi. Ai có link cũng ghi đè được các trang của app, nên để riêng, không theo vào tệp sao lưu. */
export const GOOGLE_KEY = 'keyring:google';

/* Mọi việc trình bày đều do app gửi sang, để đổi về sau không phải dán lại đoạn mã này.
   Ai có link cũng gửi được, nên đoạn mã phải tự giữ cho link chỉ ghi được, không đọc được gì trong bảng tính:
   không có doGet, và ô chữ luôn ghi thành chữ, vì công thức đọc được các trang khác. */
export const SCRIPT = `/** @OnlyCurrentDoc */

// Nhận sổ từ app Keyring. Chỉ ghi vào các trang có tên kết thúc bằng "(Keyring)", không đụng tới trang khác.
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    var book = SpreadsheetApp.getActiveSpreadsheet();
    var sheets = JSON.parse(e.postData.contents).sheets;
    sheets.forEach(function (s) {
      if (!/ \\(Keyring\\)$/.test(s.name)) throw new Error('Tên trang không phải của app: ' + s.name);
    });
    sheets.forEach(function (s) { write(book, s); });
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function write(book, s) {
  var h = s.rows.length, w = s.rows[0].length;
  var sheet = book.getSheetByName(s.name), isNew = !sheet;
  if (isNew) sheet = book.insertSheet(s.name, book.getNumSheets());
  if (sheet.getMaxRows() < h) sheet.insertRowsAfter(sheet.getMaxRows(), h - sheet.getMaxRows());
  if (sheet.getMaxColumns() < w) sheet.insertColumnsAfter(sheet.getMaxColumns(), w - sheet.getMaxColumns());
  sheet.clearContents();
  sheet.getRange(1, 1, h, w).setValues(s.rows.map(function (r) { return r.map(plain); }));
  if (!isNew) return;
  sheet.setFrozenRows(s.head);
  sheet.getRange(s.head, 1, 1, w).setFontWeight('bold');
  s.money.forEach(function (c) { sheet.getRange(1, c + 1, sheet.getMaxRows(), 1).setNumberFormat('#,##0'); });
}

// Chữ bắt đầu bằng "=" thành công thức. Dấu nháy đơn ở đầu giữ nguyên là chữ.
function plain(v) {
  if (typeof v === 'number') return v;
  return v == null || v === '' ? '' : "'" + String(v).replace(/^'/, '');
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
`;

/* Link ứng dụng web người dùng dán vào: { url } hoặc { error }.
   Google để nút chép ID triển khai ngay trên nút chép link, nên nhận cả ID. */
export function scriptUrl(text) {
  const s = String(text ?? '').trim();
  if (/^AKfy[\w-]{30,}$/.test(s)) return { url: `https://script.google.com/macros/s/${s}/exec` };
  let u;
  try { u = new URL(s); } catch { return { error: 'Dán link ứng dụng web ở bước 4 vào đây.' }; }
  if (u.protocol === 'https:' && u.hostname === 'docs.google.com') {
    return { error: 'Đây là link bảng tính. App cần link ứng dụng web ở bước 4, bắt đầu bằng script.google.com.' };
  }
  if (u.origin !== 'https://script.google.com' || !/^\/(a\/)?macros\/[\w./-]+\/exec$/.test(u.pathname)) {
    return { error: 'Link chưa đúng. Link ứng dụng web bắt đầu bằng script.google.com/macros và kết thúc bằng /exec.' };
  }
  return { url: u.origin + u.pathname };
}

/* Google hiểu ô chữ như khi gõ tay: "=..." thành công thức, "1-10" thành ngày. Dấu nháy đơn ở đầu giữ nguyên là chữ. */
const cell = v => (typeof v === 'string' && /^\P{L}|\d/u.test(v) ? `'${v}` : v ?? '');

/* Dấu của một bảng (FNV-1a), để biết tháng nào đã đổi từ lần gửi trước. */
function mark(rows) {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(rows)) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193);
  return (h >>> 0).toString(36);
}

const tables = data => monthKeys(data).map(month => {
  const rows = monthTable(data, month);
  return { month, rows, mark: mark(rows) };
});

/* Các tháng có thay đổi chưa gửi. */
export const pending = (data, rec) => tables(data).filter(t => rec.sent?.[t.month] !== t.mark).map(t => t.month);

const FAILED = 'Không gửi được. Hãy xem lại mạng. Nếu mạng vẫn tốt thì ứng dụng web chưa mở cho “Bất kỳ ai”, hoặc đã bị gỡ.';

async function deliver(post, url, body) {
  let text;
  try {
    // Dạng chữ thường thì trình duyệt không hỏi trước bằng OPTIONS, thứ Apps Script không trả lời được.
    const res = await post(url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, credentials: 'omit',
      keepalive: new TextEncoder().encode(body).length < 60000, // vẫn gửi xong khi app vừa bị đóng; trình duyệt chỉ cho tới 64 KB
      signal: AbortSignal.timeout(60000),
    });
    text = await res.text();
  } catch (err) {
    return err?.name === 'TimeoutError' ? 'Google trả lời quá lâu.' : FAILED;
  }
  try {
    const { ok, error } = JSON.parse(text);
    return ok ? '' : `Google báo lỗi: ${error}`;
  } catch {
    return 'Link này không phải của app. Hãy triển khai lại đoạn mã rồi dán link mới.';
  }
}

/* Gửi các tháng có thay đổi (all: gửi hết, cũng để thử link). Không ném lỗi: trả về bản ghi mới, có lỗi thì ở error
   và các tháng chưa gửi được vẫn nằm trong pending(). */
export async function push(rec, data, { all = false, now = new Date(), post = fetch } = {}) {
  const list = tables(data), due = all ? list : list.filter(t => rec.sent?.[t.month] !== t.mark);
  if (!due.length && !all) return { ...rec, error: '' };
  const time = `${now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })} ngày ${now.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
  const sheets = due.map(({ month, rows }) => {
    const stamp = rows[0].map((_, c) => (c ? '' : `App Keyring cập nhật lúc ${time}. Đừng sửa ở trang này, lần sau app sẽ ghi đè.`));
    return { name: tabName(month), head: 2, money: MONEY_COLUMNS, rows: [stamp, ...rows].map(r => r.map(cell)) };
  });
  const error = await deliver(post, rec.url, JSON.stringify({ sheets }));
  if (error) return { ...rec, error };
  const sent = Object.fromEntries(list.map(t => [t.month, due.includes(t) ? t.mark : rec.sent?.[t.month]]));
  return { ...rec, at: now.getTime(), error: '', sent };
}

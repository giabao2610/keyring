/* ===== Dữ liệu =====
   {
     version: 1,
     name: "Trọ ...",                          tên dãy trọ, in trên phiếu
     bank: { bin, account, holder },           tài khoản nhận tiền, để tạo mã QR
     rooms: [{ id: "p1", name: "1+3", note }],
     months: {
       "2026-12": {
         electric: 3000, water: 15000,         đơn giá của riêng tháng đó
         next?: { electric?, water? },         giá mới, dùng khi mở tháng sau
         bills: { p1: {
           rent, vacant,
           eOn, wOn,                           có đồng hồ điện / nước không
           eNew, wNew,                         số mới, null là chưa ghi
           eOld?, wOld?, debt?,                chỉ có khi sửa tay; bình thường tự lấy từ tháng trước.
                                               Số cũ có thể âm: cộng thêm phần đã dùng ở đồng hồ vừa thay
           leaving?: true,                     khách trả phòng sau tháng này, tháng sau mở ra là phòng trống
           newTenant?: true,                   khách mới từ tháng này, nợ và tiền dư của khách trước không chuyển sang
           extras: [{ name, amount, repeat }],
           payments: [{ amount, method: "ck" | "tm", date }],
           sent?, sentTotal?                   ngày gửi phiếu gần nhất, và tổng tiền (cả nợ cũ) lúc đó
         } }
       }
     }
   }
   Lưu trong localStorage của trình duyệt. Đổi STORE_KEY là bỏ lại toàn bộ dữ liệu cũ. */
export const STORE_KEY = 'keyring:v1';
export const BACKUP_KEY = 'keyring:sao-luu';
export const DATA_VERSION = 1;

export const DEFAULT_PRICES = { electric: 3000, water: 15000 };

export const freshData = () => ({
  version: DATA_VERSION,
  name: '',
  bank: { bin: '', account: '', holder: '' },
  rooms: [],
  months: {},
});

/* Khi đổi cấu trúc: tăng DATA_VERSION và thêm bước chuyển, ví dụ MIGRATIONS[1] = d => ({ ...d, version: 2 }).
   Tệp sao lưu cũ cũng đi qua đây nên vẫn khôi phục được. */
export const MIGRATIONS = {};

const isObject = o => !!o && typeof o === 'object' && !Array.isArray(o);
const isText = v => typeof v === 'string';
const isAmount = v => Number.isFinite(v) && v >= 0;
const optional = (v, ok) => v === undefined || ok(v);
const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v);

const billOk = b => isObject(b)
  && isAmount(b.rent)
  && [b.vacant, b.eOn, b.wOn].every(v => typeof v === 'boolean')
  && [b.eNew, b.wNew].every(v => v === null || isAmount(v))
  && [b.eOld, b.wOld, b.debt, b.sentTotal].every(v => optional(v, Number.isFinite))
  && [b.leaving, b.newTenant].every(v => optional(v, x => x === true))
  && optional(b.sent, isDay)
  && Array.isArray(b.extras) && b.extras.every(x => isObject(x) && isText(x.name) && isAmount(x.amount))
  && Array.isArray(b.payments) && b.payments.every(p => isObject(p) && isAmount(p.amount)
    && (p.method === 'ck' || p.method === 'tm') && (p.date === '' || isDay(p.date)));

function dataOk(d) {
  if (!isText(d.name) || !isObject(d.bank) || !Object.values(d.bank).every(isText)) return false;
  if (!Array.isArray(d.rooms) || !isObject(d.months)) return false;
  if (!d.rooms.every(r => isObject(r) && /^p\d+$/.test(r.id) && isText(r.name) && isText(r.note))) return false;
  const ids = new Set(d.rooms.map(r => r.id));
  return Object.entries(d.months).every(([k, m]) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k)
    && isObject(m) && isAmount(m.electric) && isAmount(m.water) && isObject(m.bills)
    && optional(m.next, p => isObject(p) && optional(p.electric, isAmount) && optional(p.water, isAmount))
    && Object.entries(m.bills).every(([id, b]) => ids.has(id) && billOk(b)));
}

/* Đọc dữ liệu từ localStorage hoặc từ tệp sao lưu (đã JSON.parse).
   - ok: hợp lệ, đã chuyển lên bản hiện tại. Giữ nguyên các trường không biết.
   - newer: do bản app mới hơn ghi. Không được đọc hay ghi đè.
   - invalid: hỏng, hoặc không phải dữ liệu của app. */
export function parseData(raw) {
  if (!isObject(raw) || !Number.isInteger(raw.version) || raw.version < 1) return { status: 'invalid' };
  if (raw.version > DATA_VERSION) return { status: 'newer' };
  let d = raw;
  while (d.version < DATA_VERSION) d = MIGRATIONS[d.version](d);
  return dataOk(d) ? { status: 'ok', data: d } : { status: 'invalid' };
}

/* ===== Nhắc sao lưu =====
   localStorage[BACKUP_KEY] = { first, changed, at, asked }: lần lưu dữ liệu đầu tiên, lần sửa gần nhất,
   lần sao lưu gần nhất, lần nhắc gần nhất (ms). Để riêng nên không theo vào tệp sao lưu. */
const DAY = 86400000;

export function backupReminder(rec, now) {
  const { first = 0, changed = 0, at = 0, asked = 0 } = rec ?? {};
  if (changed <= at || (asked && now - asked < 7 * DAY)) return null;
  if (!at) return now - first >= 3 * DAY ? 'never' : null;
  return now - at >= 14 * DAY ? 'stale' : null;
}

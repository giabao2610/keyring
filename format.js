/* Đọc và hiện số tiền, chỉ số, tháng. Không đụng tới giao diện nên Node chạy thử được. */

const nf = new Intl.NumberFormat('vi-VN');

export const num = n => nf.format(n);
export const money = n => `${nf.format(n)}đ`;

/* Số tiền đặt trong ô nhập. Dưới 10.000đ phải kèm "đ", nếu không đọc lại sẽ thành nghìn đồng. */
export const moneyInput = n => (n > 0 && n < 10000 ? money(n) : nf.format(n));

/* Đọc số tiền người dùng gõ; null nếu không hiểu.
   Dưới 10.000 là nghìn đồng (900 là 900.000đ, 1300 hay 1.300 là 1.300.000đ), vì tiền trọ hiếm có khoản nhỏ hơn thế.
   Khoản nhỏ thì ghi kèm đơn vị: 5.000đ, 5k. Cũng nhận 1.300.000, 1tr2, 1,5tr, "2.700.000 đ". */
export function parseMoney(text) {
  let s = String(text ?? '').toLowerCase().replace(/\s+/g, '');
  const exact = /(đ|₫|vnđ|vnd)$/.test(s);
  s = s.replace(/(vnđ|vnd|đ|₫)$/, '');
  s = s.replace(/^\d{1,3}([.,]\d{3})+(?=k?$)/, n => n.replace(/\D/g, '')); // ngăn hàng nghìn; "1.250tr" thì là số lẻ

  const m = s.match(/^(\d+)tr(\d{1,3})$/);
  if (m) return Number(m[1]) * 1e6 + Number(m[2].padEnd(3, '0')) * 1e3;

  const u = s.match(/^(\d+(?:[.,]\d+)?)(tr|k)?$/);
  if (!u) return null;
  const n = Number(u[1].replace(',', '.'));
  if (u[2]) return Math.round(n * (u[2] === 'tr' ? 1e6 : 1e3));
  return Math.round(!exact && n < 10000 ? n * 1000 : n);
}

/* Chỉ số đồng hồ: lấy đúng các chữ số đã gõ. */
export function parseCount(text) {
  const digits = String(text ?? '').replace(/\D+/g, '');
  return digits === '' ? null : Number(digits);
}

/* Đơn giá điện nước; null nếu không hiểu. Không nơi nào dưới 100đ một số, nên 3,5 hay 3k5 là 3.500đ, 15 là 15.000đ. */
export function parsePrice(text) {
  const s = String(text ?? '').toLowerCase().replace(/\s+/g, '').replace(/(vnđ|vnd|đ|₫)$/, '').replace(/^(\d+)k(\d+)$/, '$1,$2').replace(/k$/, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/\D/g, ''));
  if (!/^\d+([.,]\d+)?$/.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  return Math.round(n < 100 ? n * 1000 : n);
}

/* ===== Tháng: khóa "2026-12" ===== */
const pad = n => String(n).padStart(2, '0');
export const monthOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const dayOf = d => `${monthOf(d)}-${pad(d.getDate())}`;

export function monthLabel(ym) {
  const [y, m] = ym.split('-');
  return `${Number(m)}/${y}`;
}

export function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  return monthOf(new Date(y, m - 1 + delta, 1));
}

export function dayLabel(ymd) {
  const [, m, d] = ymd.split('-');
  return `${Number(d)}/${Number(m)}`;
}

/* Bỏ dấu và ký tự lạ: ngân hàng chỉ nhận chữ, số và dấu cách trong nội dung chuyển khoản. */
export const ascii = text => String(text)
  .normalize('NFD').replace(/\p{M}+/gu, '')
  .replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .replace(/[^A-Za-z0-9]+/g, ' ').trim();

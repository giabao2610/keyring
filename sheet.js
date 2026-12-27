/* Chuyển qua lại giữa bảng tính tiền trọ và dữ liệu của app. */
import { ascii, money, parseMoney, parseCount, monthOf, shiftMonth } from './format.js';
import { freshData, DEFAULT_PRICES } from './data.js';
import { addRooms, billOf, roomsIn, monthKeys, monthBefore, pin, unpin } from './ledger.js';

const HEADERS = {
  phong: 'name',
  'dien cu': 'eOld', 'dien moi': 'eNew', 'nuoc cu': 'wOld', 'nuoc cu 2': 'wNew', 'nuoc moi': 'wNew',
  'tien thieu': 'debt', 'no cu': 'debt', 'thanh tien': 'total', 'ghi chu': 'mark', 'cot 2': 'note', 'luu y': 'note',
  'tien dien': 'eAmount', 'tien nuoc': 'wAmount', 'tien phong': 'rent', 'khoan khac': 'extra', 'da thu': 'paid',
};
const key = v => ascii(v ?? '').toLowerCase();

const isError = v => typeof v === 'string' && /^#[A-Z0-9/]+[!?]?$/.test(v); // #VALUE!, #N/A: ô lỗi công thức
const saysVacant = v => typeof v === 'string' && /\btrong\b/.test(key(v)); // "trống", "đang trống"
const METHODS = { ck: 'ck', tm: 'tm', r: 'tm' }; // "r" (rồi) là đã trả tiền mặt

function count(v) {
  if (typeof v === 'number') return v;
  const n = parseCount(v);
  return n && /^\s*[-−]/.test(v) ? -n : n;
}
function amount(v) {
  if (typeof v === 'number') return Math.round(v);
  const s = String(v ?? '').trim(), text = s.replace(/^-/, '');
  // Số đã ngăn hàng nghìn trong bảng là ghi đủ từng đồng. Gõ tay trong app thì 1.300 là 1.300.000đ.
  const n = parseMoney(/^\d{1,3}([.,]\d{3})+$/.test(text) ? `${text}đ` : text);
  return n && s.startsWith('-') ? -n : n;
}

/* Giá trị gặp nhiều nhất. */
function commonest(list) {
  const seen = new Map();
  for (const x of list) seen.set(x, (seen.get(x) ?? 0) + 1);
  return [...seen].sort((a, b) => b[1] - a[1])[0]?.[0];
}

const isRound = n => n > 0 && n % 10000 === 0;
const range = (from, to, step) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);

/* Đơn giá lấy từ cột Tiền điện, Tiền nước. Bảng không có hai cột đó thì đoán từ Thành tiền: đúng giá thì trừ điện nước ra,
   gần như phòng nào cũng còn lại tiền phòng tròn chục nghìn; sai giá thì chỉ vài phòng tình cờ tròn.
   last: bảng của tháng trước. guessed: giá do đoán, kể cả đoán từ tháng trước. doubt: không đoán được, giá có thể sai. */
function pricesOf(lines, last) {
  const fromColumn = kind => commonest(lines.flatMap(r => {
    const price = Math.round(r[`${kind}Amount`] / ((r[`${kind}New`] ?? 0) - (r[`${kind}Old`] ?? 0)));
    return price > 0 && price < Infinity ? [price] : [];
  }));
  const e = fromColumn('e'), w = fromColumn('w');
  const usual = { electric: e ?? last?.electric ?? DEFAULT_PRICES.electric, water: w ?? last?.water ?? DEFAULT_PRICES.water };
  if (e && w) return usual;

  const used = (now, old) => (now == null && old == null ? 0 : now == null || old == null ? NaN : now - old);
  const read = lines.filter(r => r.total != null)
    .map(r => ({ e: used(r.eNew, r.eOld), w: used(r.wNew, r.wOld), rent: r.rent, money: r.total - r.debt - r.extra }))
    .filter(r => r.e >= 0 && r.w >= 0 && r.e + r.w > 0);
  const test = (electric, water) => {
    const rents = read.map(r => r.money - r.e * electric - r.w * water);
    const ok = rents.filter((n, i) => (read[i].rent == null ? isRound(n) : n === read[i].rent)).length;
    // Nhiều giá cùng ra tiền phòng tròn chục nghìn. Giá đúng thì tiền phòng hay tròn 50 nghìn, và nhiều phòng bằng nhau.
    return { electric, water, ok, score: ok + rents.filter(n => n % 50000 === 0).length / 2 + rents.length - new Set(rents).size };
  };
  const enough = read.length * 0.9;
  if (test(usual.electric, usual.water).ok >= enough) return { ...usual, guessed: last?.guessed };
  if (read.length >= 5) {
    const best = (e ? [e] : range(2000, 5000, 100))
      .flatMap(pe => (w ? [w] : range(3000, 40000, 500)).map(pw => test(pe, pw)))
      .reduce((a, b) => (b.score > a.score ? b : a));
    if (best.ok >= enough) return { electric: best.electric, water: best.water, guessed: true };
  }
  return { ...usual, doubt: true };
}

/* Đọc bảng tính đang dùng (kể cả bảng do app xuất ra) thành { electric, water, guessed, hasDebt, rooms, warnings }.
   Bảng cũ không có cột đơn giá và tiền phòng nên suy ra từ các cột còn lại.
   earlier: các bảng của những tháng trước, gần nhất đứng đầu. Bảng cũ hay xóa trống chỉ số của phòng chưa đi ghi
   (để khỏi ra tiền âm), nên số cũ phải tìm lại ở đó. */
export function readTable(rows, earlier = []) {
  const top = rows.slice(0, 10).findIndex(r => r.some(v => key(v) === 'phong'));
  if (top < 0) throw new Error('Không thấy cột “Phòng” trong trang tính này.');
  const col = {};
  rows[top].forEach((v, i) => {
    let name = HEADERS[key(v)];
    if (name === 'wOld' && 'wOld' in col) name = 'wNew'; // bảng ghi nhầm "Nước cũ" hai lần
    if (name && !(name in col)) col[name] = i;
  });
  // Cột nước mới có khi không có tên, nằm ngay sau Điện mới.
  if (!('wNew' in col) && 'eNew' in col && !key(rows[top][col.eNew + 1])) col.wNew = col.eNew + 1;

  const lines = rows.slice(top + 1)
    .map(r => name => (name in col && !isError(r[col[name]]) ? r[col[name]] : null))
    .filter(get => String(get('name') ?? '').trim() && !/^(tong|cong)\b/.test(key(get('name'))))
    .map(get => {
      const r = { get, debt: amount(get('debt')) ?? 0, extra: Math.max(0, amount(get('extra')) ?? 0) };
      for (const k of ['eOld', 'eNew', 'wOld', 'wNew']) r[k] = count(get(k));
      for (const k of ['total', 'rent', 'eAmount', 'wAmount']) r[k] = amount(get(k));
      return r;
    });
  const { electric, water, guessed, doubt } = pricesOf(lines, earlier[0]);

  const used = (now, old, price) => (now != null && old != null ? (now - old) * price : 0);
  // Phần của Thành tiền còn lại cho tiền phòng.
  const restOf = r => r.total - r.debt - r.extra - (r.eAmount ?? used(r.eNew, r.eOld, electric)) - (r.wAmount ?? used(r.wNew, r.wOld, water));
  // Ô số mới còn trống: có bảng trừ thẳng (0 − số cũ) × giá nên Thành tiền bị hụt, có bảng bỏ qua ô trống. Hụt tới âm thì
  // chắc chắn là trừ thẳng. Còn dương thì xem cả bảng, vì cùng một công thức: cách nào ra tiền phòng tròn ở nhiều phòng hơn.
  const minusOld = r => (r.eNew == null && r.eAmount == null ? (r.eOld ?? 0) * electric : 0)
    + (r.wNew == null && r.wAmount == null ? (r.wOld ?? 0) * water : 0);
  const votes = lines.filter(r => r.total && r.rent == null && minusOld(r) && restOf(r))
    .reduce((n, r) => n + (restOf(r) < 0 ? 1 : isRound(restOf(r) + minusOld(r)) - isRound(restOf(r))), 0);
  /* Tiền phòng, và có chắc không. Không chắc thì ưu tiên tiền phòng ở trang tháng trước. */
  const rentOf = r => {
    if (r.rent != null) return [r.rent, true];
    if (r.total == null) return [0, false];
    const rest = restOf(r), missing = minusOld(r);
    if (!r.total || !rest) return [0, true]; // bảng ghi 0đ là không thu tiền phòng, đừng tự thêm vào
    if (rest > 0 && (!missing || votes <= 0)) return [rest, true];
    return [rest + missing, isRound(rest + missing)];
  };

  const warnings = [], noMeter = [], unread = [], found = [], noRent = [], negative = [], differ = [];
  const seen = new Map();
  const rooms = lines.map(r => {
    const { get, debt, extra, total } = r;
    let name = String(get('name')).trim();
    const times = (seen.get(name) ?? 0) + 1;
    seen.set(name, times);
    if (times > 1) {
      warnings.push(`Có ${times} dòng trùng tên phòng ${name}, dòng sau đổi thành “${name} (${times})”.`);
      name = `${name} (${times})`;
    }
    const before = pick => earlier.map(t => t.rooms.find(x => x.name === name)).filter(Boolean).map(pick).find(v => v != null) ?? null;
    let { eOld, eNew, wOld, wNew } = r;
    if (eNew < 0 || wNew < 0) negative.push(name);
    if (eNew < 0) eNew = null;
    if (wNew < 0) wNew = null;
    const blank = eOld == null && eNew == null && wOld == null && wNew == null;
    if (eOld == null && eNew == null) eOld = before(x => x.eNew ?? x.eOld);
    if (wOld == null && wNew == null) wOld = before(x => x.wNew ?? x.wOld);

    const marks = String(get('mark') ?? '').split(',').map(s => s.trim()).filter(Boolean);
    const method = marks.map(m => METHODS[key(m)]).find(Boolean) ?? null;
    const vacant = marks.some(m => key(m) === 'trong') || ['eOld', 'eNew', 'wOld', 'wNew'].some(k => saysVacant(get(k)));
    let note = [...marks.filter(m => !METHODS[key(m)] && key(m) !== 'trong'), String(get('note') ?? '').trim()].filter(Boolean).join(', ');
    const paid = Math.max(0, 'paid' in col ? amount(get('paid')) ?? 0 : method ? total ?? 0 : 0);
    let [rent, sure] = rentOf(r);
    if (!sure || (vacant && !rent)) rent = before(x => x.rent || null) ?? rent;
    if (rent <= 0) noRent.push(name);

    // Phòng trống không có chỉ số thì vẫn coi là có đồng hồ, để lúc có khách vào app còn nhắc ghi.
    const read = eOld != null || eNew != null || wOld != null || wNew != null;
    const eOn = eOld != null || eNew != null || (vacant && !read), wOn = wOld != null || wNew != null || (vacant && !read);
    if (blank && read && !vacant) found.push(name);
    if (!eOn && !wOn) noMeter.push(name);
    else if (!vacant && ((eOn && eNew == null) || (wOn && wNew == null))) unread.push(name);
    else if (!vacant && total != null && rent > 0) {
      const ours = rent + used(eNew, eOld, electric) + used(wNew, wOld, water) + extra + debt;
      if (Math.abs(ours - total) >= 1) differ.push({ name, ours, total });
    }
    // "4 tháng" là số tháng nợ ghi tay. App tự đếm, nên chỉ giữ khi không có tiền thiếu đi kèm.
    if (/^\d+ thang$/.test(key(note))) {
      if (debt) note = '';
      else if (parseInt(note, 10) > 1) warnings.push(`Phòng ${name} ghi “${note}” nhưng không có tiền thiếu. Nếu đang nợ thì nhập thêm nợ cũ.`);
    }
    return { name, note, rent: Math.max(0, rent), eOn, wOn, eOld, eNew, wOld, wNew, debt, extra, vacant, paid, method: method ?? 'ck' };
  });
  if (!rooms.length) throw new Error('Trang tính này chưa có phòng nào.');
  const prices = `điện ${money(electric)} một số, nước ${money(water)} một khối`;
  if (guessed) warnings.push(`Bảng không có cột Tiền điện, Tiền nước nên app suy ra giá từ Thành tiền: ${prices}. Xem lại có đúng không.`);
  if (doubt && !('rent' in col)) warnings.push(`Bảng không có cột Tiền điện, Tiền nước nên app tạm tính ${prices}, tiền phòng ra số lẻ. Giá khác thì thêm hai cột đó vào bảng rồi nhập lại.`);
  if (differ.length) {
    const [{ name, ours, total }] = differ;
    warnings.push(`Phòng ${differ.map(x => x.name).join(', ')}: tiền app tính khác cột Thành tiền trong bảng, như phòng ${name} là ${money(ours)}, bảng ghi ${money(total)}. Bảng có khoản app chưa nhận ra thì nhập thêm ở Khoản khác.`);
  }
  if (noRent.length) warnings.push(`Phòng chưa có tiền phòng, cần nhập tay: ${noRent.join(', ')}.`);
  if (found.length) warnings.push(`Phòng bị bỏ trống chỉ số, app lấy số cũ từ trang tháng trước: ${found.join(', ')}.`);
  if (noMeter.length) warnings.push(`Phòng không có chỉ số điện nước, tạm để là không có đồng hồ: ${noMeter.join(', ')}.`);
  if (negative.length) warnings.push(`Phòng có chỉ số mới âm, app để trống để ghi lại: ${negative.join(', ')}.`);
  if (unread.length) warnings.push(`Phòng chưa ghi số mới: ${unread.join(', ')}.`);
  return { electric, water, guessed: !!guessed, hasDebt: 'debt' in col, rooms, warnings };
}

export function tableToData({ electric, water, rooms }, month) {
  const data = addRooms(freshData(), month, rooms.map(r => r.name), 0);
  Object.assign(data.months[month], { electric, water });
  for (const r of rooms) {
    const room = data.rooms.find(x => x.name === r.name);
    const bill = data.months[month].bills[room.id];
    room.note = r.note;
    Object.assign(bill, { rent: r.rent, vacant: r.vacant, eOn: r.eOn, wOn: r.wOn, eNew: r.eNew, wNew: r.wNew });
    if (r.eOld != null) bill.eOld = r.eOld;
    if (r.wOld != null) bill.wOld = r.wOld;
    if (r.debt) bill.debt = r.debt;
    if (r.extra) bill.extras.push({ name: 'Khoản khác', amount: r.extra, repeat: true });
    if (r.paid) bill.payments.push({ amount: r.paid, method: r.method, date: '' });
  }
  return data;
}

/* Đưa bảng vào sổ đang có: chỉ thêm hoặc thay đúng tháng month. Phòng nhận theo tên, ở tháng gần nhất có tên đó.
   Thêm một tháng vào trước tháng đang có thì tiền của tháng đang có không đổi. */
export function mergeTable(data, table, month) {
  const out = structuredClone(data), from = tableToData(table, month), old = out.months[month];
  const keys = monthKeys(out);
  const gap = k => Math.abs(Number(k.slice(0, 4)) * 12 + Number(k.slice(5)) - Number(month.slice(0, 4)) * 12 - Number(month.slice(5)));
  const near = [...keys].sort((a, b) => gap(a) - gap(b)).map(k => roomsIn(out, k));
  let last = Math.max(0, ...out.rooms.map(r => Number(r.id.slice(1))));
  const bills = {}, pinned = [];
  for (const { id, name, note } of from.rooms) {
    let room = near.map(list => list.find(r => r.name === name)).find(Boolean);
    if (!room) out.rooms.push(room = { id: `p${++last}`, name, note });
    if (note && (!room.note || !keys.some(k => k > month))) room.note = note;
    // Số cũ, nợ cũ ở lần có mặt kế tiếp của phòng này (có khi cách mấy tháng) sẽ lấy từ tháng chen vào, nên ghim lại trước.
    const next = !old && keys.find(k => k > month && out.months[k].bills[room.id]);
    if (next) { pin(out, next, room.id); pinned.push([next, room.id]); }
    // Có cột Tiền thiếu mà để trống nghĩa là không nợ.
    const bill = bills[room.id] = { ...(table.hasDebt && { debt: 0 }), ...from.months[month].bills[id] };
    // Những dấu mà bảng tính không có thì giữ lại.
    const was = old?.bills[room.id] ?? {};
    for (const k of ['newTenant', 'sent', 'sentTotal', !bill.vacant && 'leaving']) if (was[k] != null) bill[k] = was[k];
  }
  out.months[month] = { ...old, ...from.months[month], bills };
  out.rooms = out.rooms.filter(r => monthKeys(out).some(k => out.months[k].bills[r.id]));
  for (const id of Object.keys(bills)) unpin(out, month, id);
  for (const [k, id] of pinned) unpin(out, k, id);
  return out;
}

/* Sau mergeTable: những phòng mà bảng ghi số cũ, nợ cũ khác với tháng trước trong sổ. App theo bảng, chủ trọ cần biết để xem lại. */
export function mismatches(data, month) {
  const debt = [], old = [];
  for (const { id, name } of roomsIn(data, month)) {
    const past = monthBefore(data, month, id);
    if (!past) continue;
    const src = data.months[month].bills[id], was = billOf(data, past, id);
    if (src.debt != null) debt.push(name);
    if (!src.vacant && ['e', 'w'].some(k => src[`${k}Old`] != null && (was[`${k}New`] ?? was[`${k}Old`]) != null)) old.push(name);
  }
  return { debt, old };
}

/* ===== Xuất ===== cùng thứ tự cột với bảng cũ, thêm các cột app có ở cuối. */
const HEAD = ['Phòng', 'Điện cũ', 'Nước cũ', 'Điện mới', 'Nước mới', 'Tiền thiếu', 'Thành tiền', 'Ghi chú', 'Lưu ý',
  'Tiền điện', 'Tiền nước', 'Tiền phòng', 'Khoản khác', 'Đã thu', 'Còn thiếu'];
export const MONEY_COLUMNS = [5, 6, 9, 10, 11, 12, 13, 14];

export function monthTable(data, month) {
  const rows = roomsIn(data, month).map(room => {
    const b = billOf(data, month, room.id);
    const src = data.months[month].bills[room.id];
    const marks = [...new Set(b.payments.map(p => p.method))];
    if (b.vacant) marks.push('trống');
    return [
      /^\d{1,9}$/.test(room.name) ? Number(room.name) : room.name,
      src.eOn ? b.eOld : null, src.wOn ? b.wOld : null, src.eOn ? b.eNew : null, src.wOn ? b.wNew : null,
      b.debt || null, b.total, marks.join(', '), room.note,
      b.eAmount, b.wAmount, src.rent, b.extras.reduce((n, x) => n + x.amount, 0) || null, b.paid || null, b.total - b.paid,
    ];
  });
  const sum = MONEY_COLUMNS.reduce((out, c) => Object.assign(out, { [c]: rows.reduce((n, r) => n + (r[c] ?? 0), 0) }), {});
  return [HEAD, ...rows, HEAD.map((_, c) => (c === 0 ? 'Tổng' : sum[c] ?? null))];
}

/* Tên trang app ghi trên Google Trang tính (google.js). Khác tên trang làm tay để không bao giờ ghi đè lên đó. */
export const tabName = month => `Tháng ${Number(month.slice(5))}-${month.slice(0, 4)} (Keyring)`;

/* "Tháng 11" là tháng 11 gần nhất, không quá tháng sau. "Bản sao của Tháng 11" là trang chép ra để làm tháng 12.
   null nếu tên trang không nói tháng nào. */
function monthInName(name, now) {
  const [, copy, m, y] = name.trim().match(/^(bản sao của\s+)?tháng\s*(1[0-2]|0?[1-9])(?:\s*[-/. ]\s*(\d{4}))?(?:\s*\(keyring\))?$/i) ?? [];
  if (!m) return null;
  const next = shiftMonth(monthOf(now), 1);
  let guess = `${y ?? next.slice(0, 4)}-${m.padStart(2, '0')}`;
  if (copy) guess = shiftMonth(guess, 1);
  return y || guess <= next ? guess : shiftMonth(guess, -12);
}

export const guessMonth = (name, now = new Date()) => monthInName(name, now) ?? monthOf(now);

/* Các trang của những tháng trước month trong cùng tệp, gần nhất đứng đầu. Trang không đọc được thì bỏ qua. */
export const earlierTables = (book, month, now = new Date()) => book
  .map(s => ({ month: monthInName(s.name, now), rows: s.rows }))
  .filter(s => s.month && s.month < month)
  .sort((a, b) => b.month.localeCompare(a.month))
  .flatMap(s => { try { return [readTable(s.rows)]; } catch { return []; } });

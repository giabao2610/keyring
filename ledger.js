/* ===== Sổ tiền trọ =====
   Số cũ và nợ cũ không lưu sẵn mà lấy từ tháng trước mỗi lần tính, nên ghi thu muộn hay sửa số
   của tháng cũ thì các tháng sau tự đúng theo. Sửa tay (eOld, wOld, debt) thì dùng số sửa tay.
   Các hàm đổi dữ liệu trả về bản mới, không sửa bản đang có. */
import { shiftMonth } from './format.js';
import { DEFAULT_PRICES } from './data.js';

export const monthKeys = data => Object.keys(data.months).sort();
export const latestMonth = data => monthKeys(data).at(-1) ?? null;

const byName = (a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true });
export const roomsIn = (data, month) => data.rooms.filter(r => data.months[month]?.bills[r.id]).sort(byName);

const total = list => list.reduce((sum, x) => sum + x.amount, 0);

function meter(src, kind, old) {
  const now = src[`${kind}New`];
  if (src.vacant || !src[`${kind}On`]) return { state: 'off', old, now, used: null };
  if (now == null || old == null) return { state: 'missing', old, now, used: null };
  if (now < old) return { state: 'backwards', old, now, used: null };
  return { state: 'ok', old, now, used: now - old };
}

function statusOf(b) {
  if (b.eState === 'backwards' || b.wState === 'backwards') return 'backwards';
  if (b.eState === 'missing' || b.wState === 'missing') return 'unread';
  if (b.vacant && b.left === 0) return 'vacant';
  if (b.left === 0) return 'paid';
  if (b.left < 0) return 'over';
  return b.paid || b.later ? 'part' : 'due';
}

/* Số liệu của một phòng qua mọi tháng. Đi một lượt, mang theo số đồng hồ gần nhất và số tiền còn thiếu.
   Tháng nào quên ghi số thì phần chưa tính dồn sang lần ghi kế tiếp. */
function history(data, id) {
  const room = data.rooms.find(r => r.id === id);
  const out = [];
  let eLast = null, wLast = null, left = 0;
  for (const k of monthKeys(data)) {
    const { electric, water, bills: { [id]: src } } = data.months[k];
    if (!src) continue;
    const e = meter(src, 'e', src.eOld ?? eLast);
    const w = meter(src, 'w', src.wOld ?? wLast);
    const eAmount = (e.used ?? 0) * electric;
    const wAmount = (w.used ?? 0) * water;
    const extras = src.vacant ? [] : src.extras;
    const rent = src.vacant ? 0 : src.rent;
    const charges = rent + eAmount + wAmount + total(extras);
    const debt = src.debt ?? (src.newTenant ? 0 : left);
    const paid = total(src.payments);
    left = charges + debt - paid;
    out.push({
      room, month: k, vacant: src.vacant, leaving: !src.vacant && !!src.leaving, rent, extras,
      electric, eState: e.state, eOld: e.old, eNew: e.now, kwh: e.used, eAmount,
      water, wState: w.state, wOld: w.old, wNew: w.now, m3: w.used, wAmount,
      charges, debt, total: charges + debt, payments: src.payments, paid, left,
      sent: src.sent ?? null, sentTotal: src.sentTotal ?? null,
    });
    eLast = e.now ?? e.old;
    wLast = w.now ?? w.old;
  }
  return out;
}

const upTo = (bills, month) => bills.filter(b => b.month <= month);

/* Phần thiếu của một tháng mà các tháng sau đã lo, không đòi ở tháng này nữa kẻo thu hai lần: khách trả ở tháng sau
   (trừ vào nợ cũ trước), hoặc tháng sau đã sửa tay nợ cũ nên thu ở đây không làm nó giảm theo.
   later: số tiền đó; laterIn: tháng lo xong; moved: khoản sửa tay ở tháng đó vẫn chưa trả.
   Có khách mới thì dừng, nợ của khách trước nằm lại. */
function settledLater(data, bill, after) {
  const owed = Math.max(0, bill.left);
  let rest = owed, laterIn = null, moved = false;
  for (const b of after) {
    const src = data.months[b.month].bills[b.room.id];
    if (!rest || src.newTenant) break;
    if (src.debt == null && !b.paid) continue;
    laterIn = b.month;
    moved = src.debt > b.paid;
    rest = src.debt == null ? Math.max(0, rest - b.paid) : 0;
  }
  return { later: owed - rest, laterIn, moved };
}

/* Toàn bộ số liệu của một phòng trong một tháng.
   charges: tiền phát sinh trong tháng; total: cộng nợ cũ; left: bây giờ còn phải thu ở tháng này (âm là khách trả dư);
   later, laterIn, moved: xem settledLater. Số chuyển sang nợ cũ của tháng sau là total - paid.
   status: unread, backwards (chưa tính xong) | due, part, paid, over | vacant. */
export function billOf(data, month, id) {
  const bills = history(data, id), i = upTo(bills, month).length;
  const bill = { ...bills[i - 1], ...settledLater(data, bills[i - 1], bills.slice(i)) };
  bill.left -= bill.later;
  return { ...bill, status: statusOf(bill) };
}

export const isReady = b => b.status !== 'unread' && b.status !== 'backwards';

export function summary(data, month) {
  const s = { rooms: 0, vacant: 0, paid: 0, ck: 0, tm: 0, left: 0, later: 0, open: 0, unread: 0, meters: 0 };
  for (const { id } of roomsIn(data, month)) {
    const b = billOf(data, month, id);
    s.rooms++;
    if (b.vacant) s.vacant++;
    if (b.eState !== 'off' || b.wState !== 'off') s.meters++;
    if (!isReady(b)) s.unread++;
    for (const p of b.payments) s[p.method] += p.amount;
    s.paid += b.paid;
    s.later += b.later;
    if (b.left > 0) { s.left += b.left; s.open++; }
  }
  return s;
}

/* Đang nợ mấy tháng: trừ dần số còn thiếu vào tiền của từng tháng, từ tháng này lùi về trước.
   Thiếu chưa tới nửa tiền tháng thì không tính là một tháng. Nợ nhập tay từ trước khi dùng app
   không biết của tháng nào nên ước theo tiền tháng. */
export function arrears(data, month, id) {
  const bills = upTo(history(data, id), month).reverse();
  let rest = billOf(data, month, id).left;
  let count = 0;
  for (const b of bills) {
    if (rest <= 0) break;
    if (b.charges && rest >= b.charges / 2) count++;
    rest -= b.charges;
    const src = data.months[b.month].bills[id];
    if (src.debt != null) {
      const size = Math.max(b.charges, src.rent);
      if (rest > 0 && size) count += Math.round(rest / size);
      break;
    }
  }
  return count;
}

/* Tháng này dùng gấp mấy lần trung bình (tối đa 3 tháng trước), null nếu bình thường.
   Tăng ít về số lượng thì bỏ qua: từ 1 khối lên 4 khối là gấp 4 nhưng không có gì lạ.
   Chưa có tháng nào để so thì chỉ báo khi lớn quá mức (Infinity), thường là gõ thừa một số. */
const SPIKE = { e: { used: 'kwh', atLeast: 50, tooMuch: 500 }, w: { used: 'm3', atLeast: 5, tooMuch: 50 } };

export function spike(data, month, id, kind) {
  const { used, atLeast, tooMuch } = SPIKE[kind];
  const all = upTo(history(data, id), month).map(b => b[used]);
  const now = all.pop();
  const past = all.filter(u => u != null).slice(-3);
  if (now == null) return null;
  if (!past.length) return now >= tooMuch ? Infinity : null;
  const avg = Math.max(1, past.reduce((a, b) => a + b, 0) / past.length);
  return now >= avg * 3 && now - avg >= atLeast ? Math.round(now / avg) : null;
}

/* Tháng nên mở bây giờ (now là tháng trên lịch), null nếu chưa tới lúc. */
export function dueMonth(data, now) {
  const last = latestMonth(data);
  return last && last < now ? shiftMonth(last, 1) : null;
}

/* ===== Đổi dữ liệu ===== */

const newBill = rent => ({
  rent, eOn: true, wOn: true, eNew: null, wNew: null, vacant: false, extras: [], payments: [],
});

export function openNextMonth(data) {
  const last = latestMonth(data);
  const { bills, next: prices, ...rest } = data.months[last];
  const next = {};
  for (const [id, b] of Object.entries(bills)) {
    next[id] = { ...newBill(b.rent), eOn: b.eOn, wOn: b.wOn, vacant: b.vacant || !!b.leaving, extras: b.extras.filter(x => x.repeat) };
  }
  return structuredClone({ ...data, months: { ...data.months, [shiftMonth(last, 1)]: { ...rest, ...prices, bills: next } } });
}

export function dropLatestMonth(data) {
  const out = structuredClone(data);
  if (monthKeys(out).length > 1) delete out.months[latestMonth(out)];
  return out;
}

/* Tháng mới nhất đã sửa gì so với lúc vừa mở, ngoài số điện nước và tiền đã thu. Xóa tháng là mất cả những thứ này. */
export function editsIn(data) {
  const month = latestMonth(data), now = data.months[month];
  const opened = openNextMonth(dropLatestMonth(data)), was = opened.months[latestMonth(opened)];
  const settings = ({ eNew, wNew, payments, sent, sentTotal, ...b }) => JSON.stringify(Object.entries(b).sort());
  const rooms = roomsIn(data, month);
  return {
    added: rooms.filter(r => !was.bills[r.id]).map(r => r.name),
    changed: rooms.filter(r => was.bills[r.id] && settings(now.bills[r.id]) !== settings(was.bills[r.id])).map(r => r.name),
    prices: !!now.next || now.electric !== was.electric || now.water !== was.water,
  };
}

/* "4-6, 8, A1" thành 4, 5, 6, 8, A1. */
export function roomNames(text) {
  return text.split(',').map(s => s.trim()).filter(Boolean).flatMap(s => {
    const [, a, b] = s.match(/^(\d+)\s*-\s*(\d+)$/)?.map(Number) ?? [];
    return a < b && b - a < 100 ? Array.from({ length: b - a + 1 }, (_, i) => String(a + i)) : [s];
  });
}

/* Thêm phòng vào tháng đang xem và mọi tháng sau đó. Tên đã có trong tháng thì bỏ qua. */
export function addRooms(data, month, names, rent) {
  const out = structuredClone(data);
  out.months[month] ??= { ...DEFAULT_PRICES, bills: {} };
  const taken = new Set(roomsIn(out, month).map(r => r.name));
  let n = Math.max(0, ...out.rooms.map(r => Number(r.id.slice(1))));
  for (const name of names) {
    if (taken.has(name)) continue;
    taken.add(name);
    const id = `p${++n}`;
    out.rooms.push({ id, name, note: '' });
    for (const k of monthKeys(out)) if (k >= month) out.months[k].bills[id] = newBill(rent);
  }
  return out;
}

/* Lần có mặt liền trước của một phòng. */
export const monthBefore = (data, month, id) => monthKeys(data).filter(k => k < month && data.months[k].bills[id]).at(-1);

/* Các tháng liền sau mà phòng này vẫn đang trống. */
export function vacantAfter(data, month, id) {
  const later = monthKeys(data).filter(k => k > month), end = later.findIndex(k => !data.months[k].bills[id]?.vacant);
  return end < 0 ? later : later.slice(0, end);
}

/* Có khách mới từ tháng này: không gánh nợ, không hưởng tiền dư của khách trước. Các tháng liền sau đang trống cũng thành
   có khách. Tiền khách trước trả nợ trong những tháng đó thì ghi về tháng liền trước, phần trả quá nợ coi như khách mới đưa. */
export function moveIn(data, month, id) {
  const out = structuredClone(data);
  const bill = out.months[month].bills[id], past = monthBefore(out, month, id);
  const debt = Math.max(0, billOf(out, month, id).debt);
  let rest = debt;
  for (const k of [month, ...vacantAfter(out, month, id)]) {
    const b = out.months[k].bills[id], kept = [];
    for (const p of b.payments) {
      const old = Math.min(rest, p.amount);
      rest -= old;
      if (old && past) out.months[past].bills[id].payments.push({ ...p, amount: old });
      const own = past ? p.amount - old : p.amount;
      if (own) kept.push({ ...p, amount: own });
    }
    Object.assign(b, { vacant: false, payments: kept });
    // Phiếu đã gửi là để đòi nợ khách trước.
    delete b.sent;
    delete b.sentTotal;
  }
  // Số đã ghi và khoản thu một lần trong tháng này là của lúc chưa có khách mới.
  for (const kind of ['e', 'w']) {
    if (bill[`${kind}New`] != null) Object.assign(bill, { [`${kind}Old`]: bill[`${kind}New`], [`${kind}New`]: null });
  }
  bill.extras = bill.extras.filter(x => x.repeat);
  bill.newTenant = true;
  delete bill.debt;
  // Tháng đầu của sổ thì không có tháng trước để ghi về: giữ lại đúng phần nợ đã trả, coi như xong.
  if (!past && debt > rest) bill.debt = debt - rest;
  return out;
}

/* Khách cũ vẫn ở (đánh dấu trống nhầm, hoặc báo trả phòng rồi đổi ý): bỏ các dấu đó, nợ cũ và số cũ giữ nguyên.
   Các tháng liền sau đang trống cũng thành có khách. */
export function stay(data, month, id) {
  const out = structuredClone(data);
  const bill = out.months[month].bills[id], past = monthBefore(out, month, id);
  for (const k of vacantAfter(out, month, id)) out.months[k].bills[id].vacant = false;
  if (bill.vacant && past) delete out.months[past].bills[id].leaving;
  delete bill.leaving;
  bill.vacant = false;
  return out;
}

/* Ghim số cũ và nợ cũ đang dùng của một phòng, để tiền tháng này không đổi khi có tháng khác chen vào trước nó. */
export function pin(data, month, id) {
  const src = data.months[month].bills[id], { eOld, wOld, debt } = billOf(data, month, id);
  if (eOld != null) src.eOld = eOld;
  if (wOld != null) src.wOld = wOld;
  src.debt = debt;
}

/* Bỏ ghim những số trùng với số tự lấy từ tháng trước, để sau này sửa tháng trước thì tháng này tính theo. */
export function unpin(data, month, id) {
  const { bills } = data.months[month], { eOld, wOld, debt, ...src } = bills[id];
  bills[id] = src;
  const auto = billOf(data, month, id);
  if (eOld != null && eOld !== auto.eOld) src.eOld = eOld;
  if (wOld != null && wOld !== auto.wOld) src.wOld = wOld;
  if (debt != null && debt !== auto.debt) src.debt = debt;
}

/* Bỏ phòng từ tháng đang xem trở đi; số liệu các tháng trước vẫn giữ. */
export function removeRoom(data, month, id) {
  const out = structuredClone(data);
  for (const k of monthKeys(out)) if (k >= month) delete out.months[k].bills[id];
  if (!monthKeys(out).some(k => out.months[k].bills[id])) out.rooms = out.rooms.filter(r => r.id !== id);
  return out;
}

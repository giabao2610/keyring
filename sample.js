/* Dữ liệu mẫu để xem thử, số liệu bịa. Hai tháng: tháng trước và tháng này. */
import { freshData } from './data.js';
import { addRooms, openNextMonth, roomsIn } from './ledger.js';
import { shiftMonth } from './format.js';

// phòng: [tiền phòng, điện cũ, dùng tháng trước, dùng tháng này, nước cũ, tháng trước, tháng này]
const ROOMS = {
  '1+2': [1800000, 1210, 88, 95, 140, 7, 8], 3: [900000, 640, 31, 28, 52, 2, 3], 4: [900000, 2205, 45, 52, 61, 3, 2],
  5: [1000000, 310, 22, null, 18, 1, null], 6: [900000, 1875, 60, 212, 133, 4, 4], 7: [900000, 990, 0, 0, 47, 0, 0],
  8: [1200000, 3012, 71, 66, 205, 5, 6], 9: [900000, 415, 18, 25, 33, 2, 2], 10: [1000000, 1540, 39, 41, 88, 3, 3],
  11: [900000, 720, 27, 30, 59, 2, 2],
};

export function sampleData(thisMonth) {
  const last = shiftMonth(thisMonth, -1);
  let d = addRooms(freshData(), last, Object.keys(ROOMS), 0);
  const each = (month, f) => roomsIn(d, month).forEach(r => f(d.months[month].bills[r.id], ROOMS[r.name], r));
  each(last, (b, [rent, e, e1, , w, w1], r) => {
    Object.assign(b, { rent, eOld: e, eNew: e + e1, wOld: w, wNew: w + w1, vacant: r.name === '7' });
    b.extras.push({ name: 'Rác', amount: 20000, repeat: true });
    const paid = b.vacant || r.name === '9' ? 0 : r.name === '4' ? 700000 : rent + e1 * 3000 + w1 * 15000 + 20000;
    if (paid) b.payments.push({ amount: paid, method: r.name === '3' ? 'tm' : 'ck', date: `${last}-05` });
  });
  d = openNextMonth(d);
  each(thisMonth, (b, [rent, e, e1, e2, w, w1, w2], r) => {
    if (e2 == null || b.vacant) return;
    Object.assign(b, { eNew: e + e1 + e2, wNew: w + w1 + w2 });
    const total = rent + e2 * 3000 + w2 * 15000 + 20000;
    if (['1+2', '10'].includes(r.name)) b.payments.push({ amount: total, method: 'ck', date: `${thisMonth}-03` });
    if (r.name === '3') b.payments.push({ amount: total, method: 'tm', date: `${thisMonth}-04` });
    if (r.name === '8') b.payments.push({ amount: 800000, method: 'ck', date: `${thisMonth}-04` });
  });
  return { ...d, name: 'Dãy trọ mẫu', bank: { bin: '970436', account: '0000000000', holder: 'TAI KHOAN MAU' }, sample: true };
}

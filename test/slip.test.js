import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slipOf, slipText, isStale } from '../slip.js';
import { addRooms, openNextMonth, billOf } from '../ledger.js';
import { freshData } from '../data.js';

const setup = (over = {}) => {
  const d = addRooms(freshData(), '2026-12', ['8'], 1200000);
  d.name = 'Trọ Hoa Mai';
  d.bank = { bin: '970436', account: '0123456789', holder: 'NGUYEN VAN A' };
  Object.assign(d.months['2026-12'].bills.p1, { eOld: 2000, eNew: 2052, wOld: 300, wNew: 302, ...over });
  return d;
};

test('phiếu ghi rõ cách tính từng khoản', () => {
  const s = slipOf(setup({ debt: 500000, extras: [{ name: 'Rác', amount: 20000, repeat: true }] }), '2026-12', 'p1');
  assert.equal(s.title, 'Phòng 8');
  assert.equal(s.place, 'Trọ Hoa Mai');
  assert.deepEqual(s.rows, [
    { name: 'Tiền phòng', amount: 1200000 },
    { name: 'Tiền điện', amount: 156000, how: '2052 − 2000 = 52 số × 3.000đ' },
    { name: 'Tiền nước', amount: 30000, how: '302 − 300 = 2 khối × 15.000đ' },
    { name: 'Rác', amount: 20000 },
    { name: 'Nợ cũ', amount: 500000 },
  ]);
  assert.deepEqual([s.totalLabel, s.total], ['Tổng cộng', 1906000]);
});

test('đã trả một phần thì phiếu và mã QR chỉ đòi phần còn thiếu', () => {
  const s = slipOf(setup({ payments: [{ amount: 1000000, method: 'ck', date: '2026-12-02' }] }), '2026-12', 'p1');
  assert.deepEqual(s.rows.at(-1), { name: 'Đã trả', amount: -1000000 });
  assert.deepEqual([s.totalLabel, s.total], ['Còn phải trả', 386000]);
  assert.match(s.bank.qr, /5406386000/);
  assert.equal(s.bank.memo, 'Phong 8 T12 2026');
});

test('trả đủ hoặc dư thì không còn mã QR', () => {
  const s = slipOf(setup({ payments: [{ amount: 1386000, method: 'ck', date: '' }] }), '2026-12', 'p1');
  assert.deepEqual([s.totalLabel, s.total, s.bank], ['Đã trả đủ', 0, null]);
  const over = slipOf(setup({ payments: [{ amount: 1400000, method: 'ck', date: '' }] }), '2026-12', 'p1');
  assert.deepEqual([over.totalLabel, over.total], ['Trả dư', 14000]);
});

test('tháng trước trả dư thì hiện là khoản trừ', () => {
  const d = openNextMonth(setup({ payments: [{ amount: 1400000, method: 'ck', date: '' }] }));
  Object.assign(d.months['2027-01'].bills.p1, { eNew: 2052, wNew: 302 });
  assert.deepEqual(slipOf(d, '2027-01', 'p1').rows.at(-1), { name: 'Tháng trước trả dư', amount: -14000 });
});

test('số cũ âm (cộng thêm phần đã dùng ở đồng hồ cũ) thì phiếu ghi phép cộng', () => {
  const s = slipOf(setup({ eOld: -50, eNew: 20 }), '2026-12', 'p1');
  assert.deepEqual(s.rows[1], { name: 'Tiền điện', amount: 210000, how: '20 + 50 = 70 số × 3.000đ' });
});

test('tiền đổi sau khi gửi phiếu thì phiếu đã gửi thành sai', () => {
  const stale = over => isStale(billOf(setup({ sent: '2026-12-05', sentTotal: 1386000, ...over }), '2026-12', 'p1'));
  assert.equal(stale({}), false);
  assert.equal(stale({ eNew: 2053 }), true, 'sửa số');
  assert.equal(stale({ payments: [{ amount: 500000, method: 'ck', date: '' }] }), false, 'khách trả bớt thì phiếu vẫn đúng');
  assert.equal(stale({ eNew: 2053, payments: [{ amount: 1389000, method: 'ck', date: '' }] }), false, 'đã trả đủ thì thôi');
  assert.equal(stale({ eNew: 2053, sentTotal: undefined }), false, 'phiếu gửi từ trước khi app nhớ số tiền');
  assert.equal(stale({ eNew: 2053, sent: undefined, sentTotal: undefined }), false, 'chưa gửi');
});

test('phiếu của tháng cũ mà khách đã trả ở tháng sau thì không đòi lại', () => {
  const later = (amount, over = {}) => {
    const d = openNextMonth(setup({ payments: [{ amount: 1000000, method: 'ck', date: '' }] }));
    Object.assign(d.months['2027-01'].bills.p1, { eNew: 2052, wNew: 302, payments: amount ? [{ amount, method: 'tm', date: '' }] : [], ...over });
    return slipOf(d, '2026-12', 'p1');
  };
  const all = later(386000);
  assert.deepEqual([all.rows.at(-1), all.totalLabel, all.total, all.bank], [{ name: 'Trả ở tháng sau', amount: -386000 }, 'Đã trả đủ', 0, null]);
  const some = later(300000);
  assert.deepEqual([some.rows.at(-1).amount, some.totalLabel, some.total], [-300000, 'Còn phải trả', 86000]);
  assert.match(some.bank.qr, /540586000/, 'mã QR chỉ đòi phần còn thiếu');
  const moved = later(0, { debt: 200000 });
  assert.deepEqual([moved.rows.at(-1), moved.totalLabel, moved.total, moved.bank], [{ name: 'Chuyển sang tháng sau', amount: -386000 }, 'Còn phải trả', 0, null]);
});

test('chưa ghi đủ số thì chưa có phiếu', () => {
  assert.equal(slipOf(setup({ eNew: null }), '2026-12', 'p1'), null);
  assert.equal(slipOf(setup({ eNew: 1 }), '2026-12', 'p1'), null);
});

test('chưa nhập tài khoản thì phiếu không có phần chuyển khoản', () => {
  const d = setup();
  d.bank.account = '';
  assert.equal(slipOf(d, '2026-12', 'p1').bank, null);
});

test('phiếu dạng chữ để dán vào tin nhắn', () => {
  assert.equal(slipText(slipOf(setup(), '2026-12', 'p1')), [
    'PHÒNG 8, TIỀN TRỌ THÁNG 12/2026',
    '- Tiền phòng: 1.200.000đ',
    '- Tiền điện: 2052 − 2000 = 52 số × 3.000đ = 156.000đ',
    '- Tiền nước: 302 − 300 = 2 khối × 15.000đ = 30.000đ',
    'TỔNG CỘNG: 1.386.000đ',
    '',
    'Chuyển khoản: Vietcombank 0123456789, NGUYEN VAN A',
    'Nội dung: Phong 8 T12 2026',
  ].join('\n'));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  billOf, summary, arrears, spike, openNextMonth, dropLatestMonth, addRooms, removeRoom,
  roomNames, roomsIn, latestMonth, monthKeys, dueMonth, moveIn, stay, editsIn,
} from '../ledger.js';
import { freshData } from '../data.js';

const bill = (over = {}) => ({
  rent: 900000, eOn: true, wOn: true, eNew: null, wNew: null,
  vacant: false, extras: [], payments: [], ...over,
});

/* Một phòng, các tháng cho sẵn. */
const one = (months, room = { id: 'p1', name: '1', note: '' }) => ({
  ...freshData(),
  rooms: [room],
  months: Object.fromEntries(Object.entries(months).map(([k, b]) => [k, { electric: 3000, water: 15000, bills: { p1: b } }])),
});

test('tính tiền: phòng + điện + nước + nợ cũ', () => {
  const d = one({ '2026-11': bill({ rent: 1200000, eOld: 2000, eNew: 2052, wOld: 300, wNew: 302, debt: 1000000 }) });
  const b = billOf(d, '2026-11', 'p1');
  assert.equal(b.kwh, 52);
  assert.equal(b.eAmount, 156000);
  assert.equal(b.m3, 2);
  assert.equal(b.wAmount, 30000);
  assert.equal(b.charges, 1386000);
  assert.equal(b.total, 2386000);
  assert.equal(b.left, 2386000);
  assert.equal(b.status, 'due');
});

test('chưa nhập số mới thì báo chưa ghi, không ra số âm', () => {
  const b = billOf(one({ '2026-11': bill({ eOld: 1500, wOld: 150 }) }), '2026-11', 'p1');
  assert.equal(b.status, 'unread');
  assert.equal(b.kwh, null);
  assert.equal(b.eAmount, 0);
  assert.equal(b.total, 900000);
});

test('mới ghi điện mà chưa ghi nước vẫn là chưa ghi', () => {
  const b = billOf(one({ '2026-11': bill({ eOld: 10, eNew: 20, wOld: 5 }) }), '2026-11', 'p1');
  assert.equal(b.status, 'unread');
  assert.equal(b.eAmount, 30000);
});

test('số mới nhỏ hơn số cũ thì báo lỗi, không tính tiền điện', () => {
  const b = billOf(one({ '2026-11': bill({ eOld: 100, eNew: 90, wOld: 5, wNew: 6 }) }), '2026-11', 'p1');
  assert.equal(b.status, 'backwards');
  assert.equal(b.eState, 'backwards');
  assert.equal(b.eAmount, 0);
});

test('phòng không có đồng hồ thì không đòi ghi số', () => {
  const b = billOf(one({ '2026-11': bill({ eOn: false, wOn: false }) }), '2026-11', 'p1');
  assert.equal(b.status, 'due');
  assert.equal(b.total, 900000);
});

test('khoản khác được cộng vào tiền tháng', () => {
  const b = billOf(one({ '2026-11': bill({ eOn: false, wOn: false, extras: [{ name: 'Rác', amount: 20000, repeat: true }] }) }), '2026-11', 'p1');
  assert.equal(b.charges, 920000);
});

test('trả một phần, trả đủ, trả dư', () => {
  const at = payments => billOf(one({ '2026-11': bill({ eOn: false, wOn: false, payments }) }), '2026-11', 'p1');
  const part = at([{ amount: 500000, method: 'ck', date: '2026-11-05' }]);
  assert.deepEqual([part.status, part.left], ['part', 400000]);
  const full = at([{ amount: 500000, method: 'ck', date: '2026-11-05' }, { amount: 400000, method: 'tm', date: '2026-11-09' }]);
  assert.deepEqual([full.status, full.left], ['paid', 0]);
  const over = at([{ amount: 1000000, method: 'ck', date: '2026-11-05' }]);
  assert.deepEqual([over.status, over.left], ['over', -100000]);
});

test('phòng trống không tính tiền, nợ cũ vẫn còn', () => {
  const clean = billOf(one({ '2026-11': bill({ vacant: true }) }), '2026-11', 'p1');
  assert.deepEqual([clean.status, clean.total], ['vacant', 0]);
  const owing = billOf(one({ '2026-11': bill({ vacant: true, debt: 300000 }) }), '2026-11', 'p1');
  assert.deepEqual([owing.status, owing.total], ['due', 300000]);
});

test('tháng sau: số cũ và nợ tự lấy từ tháng trước', () => {
  const d = openNextMonth(one({
    '2026-12': bill({ eOld: 100, eNew: 150, wOld: 10, wNew: 12, payments: [{ amount: 600000, method: 'tm', date: '2026-12-03' }] }),
  }));
  assert.equal(latestMonth(d), '2027-01');
  const b = billOf(d, '2027-01', 'p1');
  assert.equal(b.eOld, 150);
  assert.equal(b.wOld, 12);
  assert.equal(b.debt, 900000 + 150000 + 30000 - 600000);
  assert.equal(b.status, 'unread');
});

test('khách trả dư thì tháng sau được trừ', () => {
  const d = openNextMonth(one({ '2026-11': bill({ eOn: false, wOn: false, payments: [{ amount: 1000000, method: 'ck', date: '2026-11-03' }] }) }));
  assert.equal(billOf(d, '2026-12', 'p1').total, 800000);
});

test('ghi thu muộn vào tháng cũ thì nợ tháng sau giảm theo', () => {
  const d = openNextMonth(one({ '2026-11': bill({ eOn: false, wOn: false }) }));
  assert.equal(billOf(d, '2026-12', 'p1').debt, 900000);
  d.months['2026-11'].bills.p1.payments.push({ amount: 900000, method: 'ck', date: '2026-12-01' });
  assert.equal(billOf(d, '2026-12', 'p1').debt, 0);
});

test('tháng trước quên ghi số thì điện nước dồn sang tháng sau', () => {
  const d = openNextMonth(one({ '2026-11': bill({ eOld: 100, wOld: 10 }) }));
  Object.assign(d.months['2026-12'].bills.p1, { eNew: 180, wNew: 15 });
  const b = billOf(d, '2026-12', 'p1');
  assert.equal(b.kwh, 80);
  assert.equal(b.m3, 5);
});

test('sửa tay số cũ hoặc nợ cũ thì dùng số sửa tay', () => {
  const d = openNextMonth(one({ '2026-11': bill({ eOld: 100, eNew: 150, wOld: 10, wNew: 12 }) }));
  Object.assign(d.months['2026-12'].bills.p1, { eOld: 0, eNew: 7, wNew: 12, debt: 0 });
  const b = billOf(d, '2026-12', 'p1');
  assert.equal(b.kwh, 7);
  assert.equal(b.debt, 0);
});

test('mở tháng mới giữ giá, tiền phòng, khoản lặp lại; bỏ khoản một lần và tiền đã thu', () => {
  const before = one({
    '2026-11': bill({
      rent: 1000000, eOn: false, wOn: false, sent: '2026-11-02',
      extras: [{ name: 'Rác', amount: 20000, repeat: true }, { name: 'Thay khóa', amount: 80000, repeat: false }],
      payments: [{ amount: 1100000, method: 'ck', date: '2026-11-03' }],
    }),
  });
  before.months['2026-11'].electric = 2900;
  const snapshot = structuredClone(before);
  const d = openNextMonth(before);
  assert.deepEqual(before, snapshot, 'không sửa dữ liệu cũ');
  const m = d.months['2026-12'];
  assert.equal(m.electric, 2900);
  assert.deepEqual(m.bills.p1, {
    rent: 1000000, eOn: false, wOn: false, eNew: null, wNew: null, vacant: false,
    extras: [{ name: 'Rác', amount: 20000, repeat: true }], payments: [],
  });
});

test('đổi giá ở tháng mới không làm đổi tháng cũ', () => {
  const d = openNextMonth(one({ '2026-11': bill({ eOld: 0, eNew: 10, wOld: 0, wNew: 1 }) }));
  d.months['2026-12'].electric = 3500;
  assert.equal(billOf(d, '2026-11', 'p1').eAmount, 30000);
});

test('xóa tháng mới nhất, nhưng không xóa tháng duy nhất', () => {
  const d = openNextMonth(one({ '2026-11': bill() }));
  assert.deepEqual(monthKeys(dropLatestMonth(d)), ['2026-11']);
  assert.deepEqual(monthKeys(dropLatestMonth(dropLatestMonth(d))), ['2026-11']);
});

test('biết tháng mới nhất đã sửa gì so với lúc vừa mở, để báo trước khi xóa', () => {
  let d = openNextMonth(addRooms(freshData(), '2026-11', ['1', '2', '3'], 900000));
  assert.deepEqual(editsIn(d), { added: [], changed: [], prices: false });
  Object.assign(d.months['2026-12'].bills.p1, { eNew: 20, payments: [{ amount: 100000, method: 'tm', date: '2026-12-02' }], sent: '2026-12-02', sentTotal: 5 });
  assert.deepEqual(editsIn(d), { added: [], changed: [], prices: false }, 'số đã ghi, tiền đã thu thì đếm riêng');
  d.months['2026-12'].bills.p2.rent = 1000000;
  d.months['2026-12'].bills.p3.leaving = true;
  d = addRooms(d, '2026-12', ['21'], 800000);
  d.months['2026-12'].electric = 3500;
  assert.deepEqual(editsIn(d), { added: ['21'], changed: ['2', '3'], prices: true });
  d.months['2026-12'].electric = 3000;
  d.months['2026-12'].next = { water: 18000 };
  assert.equal(editsIn(d).prices, true, 'giá đặt cho tháng sau');
});

test('tổng kết tháng', () => {
  const d = addRooms(freshData(), '2026-11', ['1', '2', '3', '4'], 1000000);
  const [a, b, c, e] = roomsIn(d, '2026-11').map(r => d.months['2026-11'].bills[r.id]);
  for (const x of [a, b, c]) Object.assign(x, { eOn: false, wOn: false });
  a.payments.push({ amount: 1000000, method: 'ck', date: '2026-11-01' });
  b.payments.push({ amount: 300000, method: 'tm', date: '2026-11-01' });
  c.payments.push({ amount: 1200000, method: 'ck', date: '2026-11-01' });
  assert.equal(e.eNew, null);
  const s = summary(d, '2026-11');
  assert.equal(s.paid, 2500000);
  assert.equal(s.ck, 2200000);
  assert.equal(s.tm, 300000);
  assert.equal(s.left, 700000 + 1000000, 'tiền dư của phòng 3 không bù cho phòng khác');
  assert.equal(s.unread, 1);
  assert.equal(s.open, 2);
  assert.equal(s.rooms, 4);
});

test('nợ mấy tháng: tính cả nợ nhập tay từ trước', () => {
  const four = one({ '2026-11': bill({ eOn: false, wOn: false, debt: 2700000 }) });
  assert.equal(arrears(four, '2026-11', 'p1'), 4);
  const two = one({ '2026-11': bill({ eOld: 0, eNew: 26, wOld: 0, wNew: 2, debt: 1010000 }) });
  assert.equal(arrears(two, '2026-11', 'p1'), 2);
});

test('nợ mấy tháng: đi qua các tháng đã mở, bỏ qua khoản thiếu lẻ', () => {
  let d = one({ '2026-10': bill({ eOn: false, wOn: false }) });
  d = openNextMonth(openNextMonth(d));
  assert.equal(arrears(d, '2026-12', 'p1'), 3);
  d.months['2026-10'].bills.p1.payments.push({ amount: 1700000, method: 'ck', date: '2026-10-05' });
  assert.equal(arrears(d, '2026-12', 'p1'), 1);
  d.months['2026-12'].bills.p1.payments.push({ amount: 1000000, method: 'ck', date: '2026-12-05' });
  assert.equal(arrears(d, '2026-12', 'p1'), 0);
});

test('cảnh báo dùng tăng bất thường so với các tháng trước', () => {
  const d = openNextMonth(one({ '2026-11': bill({ eOld: 100, eNew: 140, wOld: 10, wNew: 13 }) }));
  const b = d.months['2026-12'].bills.p1;
  Object.assign(b, { eNew: 200, wNew: 16 });
  assert.equal(spike(d, '2026-12', 'p1', 'e'), null);
  b.eNew = 1900;
  assert.equal(spike(d, '2026-12', 'p1', 'e'), 44);
  assert.equal(spike(d, '2026-12', 'p1', 'w'), null);
});

test('tháng đầu tiên chưa có gì để so thì chỉ cảnh báo khi lớn quá mức, như gõ thừa một số', () => {
  const first = over => one({ '2026-11': bill({ eOld: 1700, eNew: 1755, wOld: 200, wNew: 203, ...over }) });
  assert.equal(spike(first({ eNew: 2100 }), '2026-11', 'p1', 'e'), null);
  assert.equal(spike(first({ eNew: 17550 }), '2026-11', 'p1', 'e'), Infinity);
  assert.equal(spike(first({}), '2026-11', 'p1', 'w'), null);
  assert.equal(spike(first({ wNew: 2030 }), '2026-11', 'p1', 'w'), Infinity);
});

test('tên phòng: gõ từng tên hoặc một dải', () => {
  assert.deepEqual(roomNames('1+3'), ['1+3']);
  assert.deepEqual(roomNames('4-6, 8, A1'), ['4', '5', '6', '8', 'A1']);
  assert.deepEqual(roomNames('  '), []);
  assert.deepEqual(roomNames('9-2'), ['9-2'], 'không phải dải tăng thì là tên');
});

test('thêm phòng: xếp theo số, bỏ tên trùng, có mặt ở cả tháng sau', () => {
  let d = addRooms(freshData(), '2026-11', ['10', '2', '1+3'], 900000);
  d = openNextMonth(d);
  d = addRooms(d, '2026-11', ['2', '4'], 800000);
  assert.deepEqual(roomsIn(d, '2026-11').map(r => r.name), ['1+3', '2', '4', '10']);
  assert.deepEqual(roomsIn(d, '2026-12').map(r => r.name), ['1+3', '2', '4', '10']);
  assert.equal(new Set(d.rooms.map(r => r.id)).size, 4);
  const mới = d.rooms.find(r => r.name === '4');
  assert.equal(d.months['2026-12'].bills[mới.id].rent, 800000);
});

test('xóa phòng: tháng cũ vẫn còn, mã phòng không dùng lại', () => {
  let d = openNextMonth(addRooms(freshData(), '2026-11', ['1', '2'], 900000));
  const id = d.rooms.find(r => r.name === '2').id;
  d = removeRoom(d, '2026-12', id);
  assert.deepEqual(roomsIn(d, '2026-11').map(r => r.name), ['1', '2']);
  assert.deepEqual(roomsIn(d, '2026-12').map(r => r.name), ['1']);
  d = removeRoom(d, '2026-11', id);
  assert.deepEqual(d.rooms.map(r => r.name), ['1'], 'không còn tháng nào thì bỏ hẳn');
});

test('nhiều năm dữ liệu vẫn tính nhanh', () => {
  let d = addRooms(freshData(), '2020-01', roomNames('1-40'), 900000);
  for (let i = 0; i < 100; i++) d = openNextMonth(d);
  const month = latestMonth(d);
  const t = performance.now();
  summary(d, month);
  for (const r of roomsIn(d, month)) arrears(d, month, r.id);
  assert.ok(performance.now() - t < 200);
});

test('sang tháng mới thì tới lúc mở tháng, kể cả khi còn phòng chưa ghi số', () => {
  const read = one({ '2026-12': bill({ eOld: 10, eNew: 20, wOld: 5, wNew: 6 }) });
  assert.equal(dueMonth(read, '2027-01'), '2027-01');
  assert.equal(dueMonth(read, '2027-03'), '2027-01', 'bỏ lâu thì mở lần lượt từng tháng');
  assert.equal(dueMonth(read, '2026-12'), null, 'chưa hết tháng');
  assert.equal(dueMonth(read, '2026-11'), null, 'đã mở trước cho tháng sau');
  assert.equal(dueMonth(one({ '2026-12': bill({ eOld: 10, wOld: 5 }) }), '2027-01'), '2027-01', 'còn phòng chưa ghi số');
  assert.equal(dueMonth(freshData(), '2027-01'), null, 'sổ trống');
});

test('giá mới đặt cho tháng sau: tháng này giữ giá cũ, mở tháng sau mới dùng', () => {
  const d = one({ '2026-12': bill({ eOld: 0, eNew: 10, wOld: 0, wNew: 1 }) });
  d.months['2026-12'].next = { electric: 3500 };
  assert.equal(billOf(d, '2026-12', 'p1').eAmount, 30000);
  const n = openNextMonth(d);
  assert.deepEqual([n.months['2027-01'].electric, n.months['2027-01'].water, n.months['2027-01'].next], [3500, 15000, undefined]);
  assert.equal(billOf(n, '2026-12', 'p1').eAmount, 30000);
});

/* ===== Khách ra, khách vào ===== */
const pay = (amount, date = '2026-12-05') => ({ amount, method: 'tm', date });

test('khách trả phòng sau tháng này: tháng này vẫn tính đủ, tháng sau phòng trống', () => {
  const d = one({ '2026-12': bill({ eOld: 100, eNew: 130, wOld: 10, wNew: 12, leaving: true, payments: [pay(1020000)] }) });
  assert.deepEqual([billOf(d, '2026-12', 'p1').status, billOf(d, '2026-12', 'p1').leaving], ['paid', true]);
  const n = openNextMonth(d), b = billOf(n, '2027-01', 'p1');
  assert.deepEqual([b.status, b.leaving, b.total], ['vacant', false, 0]);
  assert.equal(billOf(openNextMonth(n), '2027-02', 'p1').status, 'vacant', 'chưa có khách thì vẫn trống');
});

test('khách mới không gánh nợ và không hưởng tiền của khách trước', () => {
  for (const [paid, left] of [[0, 1020000], [1020000, 0], [1100000, -80000]]) {
    let d = openNextMonth(one({ '2026-12': bill({ eOld: 100, eNew: 130, wOld: 10, wNew: 12, leaving: true, payments: paid ? [pay(paid)] : [] }) }));
    assert.equal(billOf(d, '2027-01', 'p1').left, left, 'phòng trống còn giữ phần của khách trước');
    d = moveIn(d, '2027-01', 'p1');
    Object.assign(d.months['2027-01'].bills.p1, { eNew: 140, wNew: 13 });
    const b = billOf(d, '2027-01', 'p1');
    assert.deepEqual([b.status, b.debt, b.kwh, b.left], ['due', 0, 10, 945000], `khách trước trả ${paid}`);
    assert.equal(billOf(d, '2026-12', 'p1').left, left, 'tháng cũ vẫn xem được');
  }
});

test('khách trước trả nợ ngay trong tháng khách mới vào thì khoản đó ghi về tháng cũ', () => {
  const start = () => openNextMonth(one({ '2026-12': bill({ eOn: false, wOn: false, leaving: true }) }));
  let d = start();
  d.months['2027-01'].bills.p1.payments = [pay(900000, '2027-01-03')];
  d = moveIn(d, '2027-01', 'p1');
  assert.deepEqual([billOf(d, '2027-01', 'p1').left, billOf(d, '2027-01', 'p1').paid, billOf(d, '2026-12', 'p1').left], [900000, 0, 0]);
  assert.deepEqual(d.months['2026-12'].bills.p1.payments, [pay(900000, '2027-01-03')]);

  d = start();
  d.months['2027-01'].bills.p1.payments = [pay(1400000, '2027-01-03')];
  d = moveIn(d, '2027-01', 'p1');
  assert.deepEqual([billOf(d, '2027-01', 'p1').paid, billOf(d, '2026-12', 'p1').left], [500000, 0], 'phần dư là tiền khách mới đưa trước');
});

test('số đã ghi trước khi khách mới vào là số bắt đầu của khách mới', () => {
  let d = openNextMonth(one({ '2026-12': bill({ eOld: 100, eNew: 130, wOld: 10, wNew: 12 }) }));
  Object.assign(d.months['2027-01'].bills.p1, { eNew: 160, vacant: true });
  d = moveIn(d, '2027-01', 'p1');
  const b = billOf(d, '2027-01', 'p1');
  assert.deepEqual([b.eOld, b.eNew, b.wOld, b.wNew, b.status], [160, null, 12, null, 'unread']);
});

test('khách mới không gánh khoản thu một lần, không mang dấu đã gửi phiếu của khách trước', () => {
  let d = openNextMonth(one({ '2026-12': bill({ eOld: 100, eNew: 130, wOld: 10, wNew: 12 }) }));
  Object.assign(d.months['2027-01'].bills.p1, {
    vacant: true, sent: '2027-01-03', sentTotal: 1020000,
    extras: [{ name: 'Đền khóa', amount: 150000, repeat: false }, { name: 'Rác', amount: 20000, repeat: true }],
  });
  d = moveIn(d, '2027-01', 'p1');
  const b = d.months['2027-01'].bills.p1;
  assert.deepEqual(b.extras.map(x => x.name), ['Rác']);
  assert.deepEqual([b.sent, b.sentTotal], [undefined, undefined]);
});

test('khách trước trả nợ ghi ở tháng sau nữa thì khoản đó vẫn là của khách trước', () => {
  let d = openNextMonth(openNextMonth(one({ '2026-11': bill({ eOn: false, wOn: false, leaving: true }) })));
  Object.assign(d.months['2027-01'].bills.p1, { payments: [pay(900000, '2027-01-03')], sent: '2027-01-02', sentTotal: 900000 });
  d = moveIn(d, '2026-12', 'p1');
  assert.deepEqual(['2026-11', '2026-12', '2027-01'].map(k => billOf(d, k, 'p1').left), [0, 900000, 1800000]);
  assert.deepEqual(d.months['2026-11'].bills.p1.payments, [pay(900000, '2027-01-03')]);
  assert.equal(d.months['2027-01'].bills.p1.sent, undefined, 'phiếu đòi nợ khách trước');
});

test('khách mới: gõ nợ cũ rồi xóa trống ô thì nợ của khách trước không quay lại', () => {
  const d = moveIn(openNextMonth(one({ '2026-12': bill({ eOn: false, wOn: false, leaving: true }) })), '2027-01', 'p1');
  const b = d.months['2027-01'].bills.p1;
  b.debt = 50000;
  assert.equal(billOf(d, '2027-01', 'p1').debt, 50000);
  delete b.debt;
  assert.equal(billOf(d, '2027-01', 'p1').debt, 0);
  d.months['2026-12'].bills.p1.rent = 1000000;
  assert.equal(billOf(d, '2027-01', 'p1').left, 900000, 'sửa tháng của khách trước cũng không ảnh hưởng');
  assert.equal(billOf(openNextMonth(d), '2027-02', 'p1').debt, 900000, 'tháng sau thì nợ của khách mới chuyển tiếp như thường');
});

test('đánh dấu trống nhầm, khách cũ vẫn ở: nợ cũ, số cũ, số đã ghi còn nguyên', () => {
  const d = openNextMonth(one({ '2026-12': bill({ eOld: 100, eNew: 130, wOld: 10, wNew: 12 }) }));
  Object.assign(d.months['2027-01'].bills.p1, { eNew: 160, wNew: 14 });
  const wrong = structuredClone(d);
  wrong.months['2027-01'].bills.p1.vacant = true;
  const before = structuredClone(wrong);
  assert.deepEqual(stay(wrong, '2027-01', 'p1'), d);
  assert.deepEqual(wrong, before, 'không sửa dữ liệu cũ');
});

test('báo trả phòng, đã mở tháng sau rồi khách lại ở tiếp: sửa ở tháng nào cũng như chưa từng báo', () => {
  const open = over => openNextMonth(openNextMonth(one({ '2026-12': bill({ eOn: false, wOn: false, ...over }) })));
  for (const k of ['2026-12', '2027-01']) assert.deepEqual(stay(open({ leaving: true }), k, 'p1'), open({}), k);
});

test('khách cũ ở tiếp chỉ đổi các tháng đang trống liền sau, không đụng tới khách khác về sau', () => {
  let d = one({ '2026-10': bill({ eOn: false, wOn: false, leaving: true }) });
  for (let i = 0; i < 3; i++) d = openNextMonth(d);
  d = moveIn(d, '2027-01', 'p1');
  d.months['2027-01'].bills.p1.leaving = true;
  const n = stay(d, '2026-11', 'p1');
  assert.deepEqual(['2026-10', '2026-11', '2026-12', '2027-01'].map(k => billOf(n, k, 'p1').left), [900000, 1800000, 2700000, 900000]);
  assert.equal(n.months['2027-01'].bills.p1.leaving, true);
});

test('khách mới vào ngay tháng đầu của sổ mà khách trước vừa trả nợ', () => {
  let d = one({ '2026-12': bill({ eOn: false, wOn: false, vacant: true, debt: 300000, payments: [pay(300000)] }) });
  d = moveIn(d, '2026-12', 'p1');
  assert.equal(billOf(d, '2026-12', 'p1').left, 900000);
  d = one({ '2026-12': bill({ eOn: false, wOn: false, vacant: true, debt: 300000 }) });
  assert.equal(billOf(moveIn(d, '2026-12', 'p1'), '2026-12', 'p1').left, 900000);
});

test('khách mới vào từ một tháng cũ thì các tháng sau đang trống cũng có khách, nợ của khách mới vẫn chuyển tiếp', () => {
  let d = one({ '2026-10': bill({ eOn: false, wOn: false, vacant: true }) });
  d = openNextMonth(openNextMonth(d));
  const before = structuredClone(d);
  const n = moveIn(d, '2026-11', 'p1');
  assert.deepEqual(d, before, 'không sửa dữ liệu cũ');
  assert.deepEqual(['2026-10', '2026-11', '2026-12'].map(k => billOf(n, k, 'p1').left), [0, 900000, 1800000]);
});

/* ===== Nợ của tháng cũ, trả ở tháng sau ===== */
/* Phòng không đồng hồ, mỗi tháng 900.000đ, từ tháng 10. Mỗi phần tử là tiền trả trong một tháng, hoặc những gì cần ghi đè. */
const chain = (...list) => {
  let d = one({ '2026-10': bill({ eOn: false, wOn: false }) });
  list.forEach((x, i) => {
    if (i) d = openNextMonth(d);
    const over = typeof x === 'number' ? { payments: x ? [pay(x)] : [] } : x;
    Object.assign(d.months[latestMonth(d)].bills.p1, over);
  });
  return d;
};
const seen = (d, k) => { const b = billOf(d, k, 'p1'); return [b.left, b.later, b.laterIn, b.status]; };

test('nợ tháng cũ mà khách trả ở tháng sau thì tháng cũ không đòi nữa', () => {
  const d = chain(400000, 1400000);
  assert.deepEqual(seen(d, '2026-10'), [0, 500000, '2026-11', 'paid']);
  assert.deepEqual(seen(d, '2026-11'), [0, 0, null, 'paid']);
  assert.deepEqual(seen(chain(0, 0), '2026-10'), [900000, 0, null, 'due'], 'chưa trả thì vẫn còn đòi');
});

test('tiền trả ở tháng sau trừ vào nợ cũ trước, còn lại mới tính cho tháng đó', () => {
  const d = chain(0, 600000, 500000);
  assert.deepEqual(seen(d, '2026-10'), [0, 900000, '2026-12', 'paid'], 'trả làm hai lần, xong ở tháng 12');
  assert.deepEqual(seen(chain(0, 600000), '2026-10'), [300000, 600000, '2026-11', 'part']);
  assert.deepEqual(seen(d, '2026-11'), [900000 + 900000 - 600000 - 500000, 500000, '2026-12', 'part']);
  assert.equal(billOf(d, '2026-12', 'p1').left, 900000 * 3 - 1100000);
});

test('thu ở tháng cũ đúng số còn đòi thì tháng sau bớt đúng chừng đó, không thành trả dư', () => {
  const d = chain(0, 600000, 0), { left } = billOf(d, '2026-10', 'p1'), was = billOf(d, '2026-12', 'p1').left;
  d.months['2026-10'].bills.p1.payments.push(pay(left));
  assert.deepEqual(['2026-10', '2026-11', '2026-12'].map(k => billOf(d, k, 'p1').left), [0, 900000, was - left]);
});

test('khách mới vào thì nợ của khách trước nằm lại tháng cũ, tiền khách mới trả không trừ vào đó', () => {
  const d = chain(0, { newTenant: true, payments: [pay(900000)] });
  assert.deepEqual(seen(d, '2026-10'), [900000, 0, null, 'due']);
});

test('nợ cũ đã sửa tay ở tháng sau thì chỉ còn đòi ở tháng đó', () => {
  const moved = d => { const b = billOf(d, '2026-10', 'p1'); return [b.left, b.later, b.laterIn, b.moved]; };
  assert.deepEqual(moved(chain(0, { debt: 300000 })), [0, 900000, '2026-11', true], 'thu ở tháng 10 thì nợ nhập tay ở tháng 11 không giảm theo');
  assert.deepEqual(moved(chain(0, { debt: 0 })), [0, 900000, '2026-11', false], 'ghi là hết nợ');
  assert.deepEqual(moved(chain(0, { debt: 300000, payments: [pay(300000)] })), [0, 900000, '2026-11', false], 'phần nhập tay cũng đã trả');
  assert.deepEqual(moved(chain(0, 200000, { debt: 300000 })), [0, 900000, '2026-12', true]);
  assert.deepEqual(moved(chain(0, { newTenant: true, debt: 300000 })), [900000, 0, null, false], 'nợ của khách mới thì không liên quan');
});

test('khách trả dư ở tháng cũ thì vẫn ghi là trả dư', () => {
  assert.deepEqual(seen(chain(1000000, 800000), '2026-10'), [-100000, 0, null, 'over']);
});

test('tổng kết và số tháng nợ của tháng cũ cũng chỉ tính phần còn đòi', () => {
  const s = (d, k) => { const { left, open, paid, later } = summary(d, k); return { left, open, paid, later }; };
  assert.deepEqual(s(chain(400000, 1400000), '2026-10'), { left: 0, open: 0, paid: 400000, later: 500000 });
  assert.deepEqual(s(chain(0, 600000), '2026-10'), { left: 300000, open: 1, paid: 0, later: 600000 });
  const d = chain(0, 0, 0, 1800000);
  assert.deepEqual(['2026-10', '2026-11', '2026-12', '2027-01'].map(k => arrears(d, k, 'p1')), [0, 0, 1, 2]);
});

test('số cũ âm vẫn tính được', () => {
  const b = billOf(one({ '2026-12': bill({ eOld: -50, eNew: 20, wOld: 5, wNew: 6 }) }), '2026-12', 'p1');
  assert.deepEqual([b.kwh, b.status], [70, 'due']);
});

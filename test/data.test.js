import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshData, parseData, backupReminder, DATA_VERSION } from '../data.js';
import { addRooms, openNextMonth } from '../ledger.js';

const sample = () => openNextMonth(addRooms(freshData(), '2026-11', ['1', '2'], 900000));

test('dữ liệu do app tạo thì đọc lại được nguyên vẹn', () => {
  const d = sample();
  const r = parseData(JSON.parse(JSON.stringify(d)));
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.data, d);
});

test('giữ lại trường lạ do bản mới thêm vào', () => {
  assert.equal(parseData({ ...sample(), khac: 1 }).data.khac, 1);
});

test('số cũ âm, phiếu đã gửi, khách sắp trả phòng, giá mới của tháng sau: đọc lại được', () => {
  const d = sample();
  Object.assign(d.months['2026-12'].bills.p1, { eOld: -50, wOld: -3, sent: '2026-12-05', sentTotal: 1120000, leaving: true });
  d.months['2026-12'].bills.p2.newTenant = true;
  d.months['2026-12'].next = { electric: 3500 };
  assert.deepEqual(parseData(JSON.parse(JSON.stringify(d))), { status: 'ok', data: d });
});

test('dữ liệu do bản mới hơn ghi thì không đọc', () => {
  assert.equal(parseData({ ...sample(), version: DATA_VERSION + 1 }).status, 'newer');
});

test('dữ liệu hỏng thì từ chối', () => {
  const broken = [
    null, [], {}, { version: 1 },
    { ...sample(), rooms: [{ name: '1' }] },
    { ...sample(), months: { 'thang-1': {} } },
  ];
  const badRent = sample(); badRent.months['2026-11'].bills.p1.rent = '900k'; broken.push(badRent);
  const badPay = sample(); badPay.months['2026-11'].bills.p1.payments = [{ amount: 'x' }]; broken.push(badPay);
  const ghost = sample(); ghost.months['2026-11'].bills.p99 = ghost.months['2026-11'].bills.p1; broken.push(ghost);
  for (const over of [{ eNew: -1 }, { leaving: 1 }, { newTenant: 'có' }, { sentTotal: 'x' }]) {
    const bad = sample(); Object.assign(bad.months['2026-11'].bills.p1, over); broken.push(bad);
  }
  const badNext = sample(); badNext.months['2026-12'].next = { electric: '3500' }; broken.push(badNext);
  const proto = sample(); proto.rooms.push({ id: '__proto__', name: 'x', note: '' }); broken.push(proto);
  broken.forEach((b, i) => assert.equal(parseData(b).status, 'invalid', `mẫu ${i}`));
});

test('nhắc sao lưu', () => {
  const day = 86400000, now = 100 * day;
  assert.equal(backupReminder({}, now), null, 'chưa có thay đổi nào');
  assert.equal(backupReminder({ first: now - 2 * day, changed: now }, now), null, 'mới dùng');
  assert.equal(backupReminder({ first: now - 4 * day, changed: now }, now), 'never');
  assert.equal(backupReminder({ first: 1, at: now - 20 * day, changed: now - day }, now), 'stale');
  assert.equal(backupReminder({ first: 1, at: now - 20 * day, changed: now - 21 * day }, now), null, 'không có gì mới');
  assert.equal(backupReminder({ first: 1, at: now - 5 * day, changed: now }, now), null, 'vừa sao lưu');
  assert.equal(backupReminder({ first: 1, at: now - 20 * day, changed: now, asked: now - day }, now), null, 'vừa nhắc');
});

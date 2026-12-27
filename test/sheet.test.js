import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readXlsx, writeXlsx, parseCsv } from '../xlsx.js';
import { readTable, earlierTables, tableToData, mergeTable, mismatches, monthTable, guessMonth } from '../sheet.js';
import { parseData } from '../data.js';
import { billOf, roomsIn, openNextMonth, monthKeys, removeRoom, summary } from '../ledger.js';

const file = readFileSync(new URL('./fixtures/bang-mau.xlsx', import.meta.url));
const bytes = new Uint8Array(file).buffer;
const book = await readXlsx(bytes);

test('đọc tệp xlsx: đủ trang tính, chữ, số, ô trống', () => {
  assert.deepEqual(book.map(s => s.name), ['Tháng 10', 'Bản sao của Tháng 10']);
  const [head, first, second] = book[0].rows;
  assert.equal(head[1], 'Điện cũ');
  assert.deepEqual(first.slice(0, 8), ['1+2', 1000, 100, 1040, 104, 1500000, 3180000, null]);
  assert.equal(second[0], 3);
});

const table = readTable(book[0].rows);
const room = name => table.rooms.find(r => r.name === name);

test('bảng cũ: nhận ra cột "Nước cũ" thứ hai là nước mới', () => {
  assert.deepEqual([room('1+2').wOld, room('1+2').wNew], [100, 104]);
});

test('bảng cũ: suy ra đơn giá và tiền phòng', () => {
  assert.equal(table.electric, 3000);
  assert.equal(table.water, 15000);
  assert.deepEqual(table.rooms.map(r => [r.name, r.rent]), [
    ['1+2', 1500000], ['3', 1000000], ['4', 1000000], ['5', 1000000], ['6', 900000], ['7', 1100000], ['8', 900000],
  ], 'phòng 5 chưa nhập số mới (thành tiền âm) vẫn ra đúng tiền phòng; dòng Tổng bị bỏ');
});

test('bảng cũ: nợ dạng chữ, ghi chú, đã thu', () => {
  assert.equal(room('4').debt, 3000000);
  assert.equal(room('4').note, '', '“4 tháng” đã có tiền thiếu đi kèm thì bỏ, vì app tự đếm số tháng nợ');
  assert.equal(room('6').note, '3 tháng', 'không rõ nghĩa thì giữ lại');
  assert.deepEqual([room('3').paid, room('3').method], [1060000, 'ck']);
  assert.deepEqual([room('7').paid, room('7').method], [2380000, 'tm']);
  assert.equal(room('1+2').paid, 0);
});

test('bảng cũ: nhắc những chỗ cần xem lại', () => {
  const text = table.warnings.join('\n');
  assert.match(text, /Phòng 6 ghi “3 tháng” nhưng không có tiền thiếu/);
  assert.doesNotMatch(text, /Phòng 4 ghi/);
  assert.match(text, /không có chỉ số.*4, 6/i);
  assert.match(text, /chưa ghi số mới.*5/i);
});

test('đưa bảng cũ vào sổ: tiền từng phòng khớp với bảng', () => {
  const d = tableToData(table, '2026-10');
  assert.equal(parseData(structuredClone(d)).status, 'ok');
  const got = Object.fromEntries(roomsIn(d, '2026-10').map(r => [r.name, billOf(d, '2026-10', r.id)]));
  assert.equal(got['1+2'].total, 3180000);
  assert.equal(got['4'].total, 4000000);
  assert.equal(got['7'].total, 2380000);
  assert.equal(got['7'].status, 'paid');
  assert.equal(got['5'].status, 'unread');
  assert.equal(got['8'].status, 'due');
});

test('thiếu cột Phòng thì báo rõ', () => {
  assert.throws(() => readTable([['a', 'b'], [1, 2]]), /cột “Phòng”/);
});

test('xuất Excel rồi nhập lại ra cùng số tiền', async () => {
  const d = openNextMonth(tableToData(table, '2026-10'));
  const bills = d.months['2026-11'].bills;
  const ids = Object.fromEntries(d.rooms.map(r => [r.name, r.id]));
  Object.assign(bills[ids['1+2']], { eNew: 1100, wNew: 110, extras: [{ name: 'Rác', amount: 20000, repeat: true }], payments: [{ amount: 700000, method: 'tm', date: '2026-11-04' }] });
  bills[ids['8']].vacant = true;
  const out = await readXlsx(writeXlsx([{ name: 'Tháng 11-2026', rows: monthTable(d, '2026-11') }]).buffer);
  assert.equal(out[0].name, 'Tháng 11-2026');
  const back = tableToData(readTable(out[0].rows), '2026-11');
  const list = x => roomsIn(x, '2026-11').map(r => { const b = billOf(x, '2026-11', r.id); return [r.name, b.status, b.rent, b.total, b.left]; });
  assert.deepEqual(list(back), list(d));
});

test('chữ có ký tự đặc biệt của XML vẫn nguyên vẹn', async () => {
  const rows = [['Phòng <A> & "B"', 1.5, null, 'dòng 1\ndòng 2']];
  assert.deepEqual((await readXlsx(writeXlsx([{ name: 'A&B', rows }]).buffer))[0], { name: 'A&B', rows });
});

test('tệp không phải xlsx thì báo lỗi', async () => {
  await assert.rejects(readXlsx(new TextEncoder().encode('không phải excel').buffer), /xlsx/);
});

test('csv: dấu phẩy, dấu nháy, số kiểu Việt Nam', () => {
  const rows = parseCsv('\uFEFFPhòng,Thành tiền,Tiền thiếu\r\n"1,2","1.300.000 đ",\r\n3,900.000,"a ""b"""\n');
  assert.deepEqual(rows, [['Phòng', 'Thành tiền', 'Tiền thiếu'], ['1,2', '1.300.000 đ', ''], ['3', '900.000', 'a "b"']]);
  const t = readTable(rows.map(r => r.slice(0, 2)));
  assert.deepEqual(t.rooms.map(r => r.rent), [1300000, 900000]);
});

test('tiền dạng chữ đã ngăn hàng nghìn là ghi đủ từng đồng, khác với gõ tay trong app', () => {
  const t = readTable([['Phòng', 'Tiền thiếu', 'Tiền phòng', 'Khoản khác', 'Thành tiền'], ['1', '5.000', '1,300,000', '2.000 đ', '1.307.000']]);
  assert.deepEqual([t.rooms[0].debt, t.rooms[0].rent, t.rooms[0].extra], [5000, 1300000, 2000]);
});

test('xuất bảng một tháng cũ: Còn thiếu là số thiếu lúc hết tháng đó, khớp Thành tiền trừ Đã thu và Tiền thiếu của tháng sau', () => {
  const d = openNextMonth(tableToData(readTable([['Phòng', 'Điện cũ', 'Điện mới', 'Tiền phòng', 'Đã thu'], [1, 0, 10, 900000, 500000]]), '2026-11'));
  Object.assign(d.months['2026-12'].bills.p1, { eNew: 20, payments: [{ amount: 1360000, method: 'tm', date: '2026-12-03' }] });
  assert.equal(billOf(d, '2026-11', 'p1').left, 0, 'trong app thì tháng 11 không đòi nữa');
  const at = (k, name) => { const [head, row] = monthTable(d, k); return row[head.indexOf(name)]; };
  assert.deepEqual([at('2026-11', 'Thành tiền'), at('2026-11', 'Đã thu'), at('2026-11', 'Còn thiếu'), at('2026-12', 'Tiền thiếu')], [930000, 500000, 430000, 430000]);
});

test('đoán tháng từ tên trang tính', () => {
  const now = new Date(2026, 11, 27);
  assert.equal(guessMonth('Tháng 11', now), '2026-11');
  assert.equal(guessMonth('Tháng 3', now), '2026-03');
  assert.equal(guessMonth('Tháng 1-2027', now), '2027-01');
  assert.equal(guessMonth('Bản sao của Tháng 11', now), '2026-12', 'không chắc thì lấy tháng hiện tại');
  assert.equal(guessMonth('Trang tính1', now), '2026-12');
  assert.equal(guessMonth('Bản sao của Tháng 11', new Date(2027, 0, 5)), '2026-12', 'bản sao của tháng 11 là tháng 12, dù nhập muộn');
  assert.equal(guessMonth('Bản sao của Tháng 12', now), '2027-01');
  assert.equal(guessMonth('Tháng 12', new Date(2027, 0, 5)), '2026-12', 'tháng 12 mở vào tháng 1 là của năm ngoái');
});

test('hai dòng trùng tên phòng thì giữ cả hai và báo', () => {
  const t = readTable([['Phòng', 'Thành tiền'], [3, 900000], [3, 1000000]]);
  assert.deepEqual(t.rooms.map(r => [r.name, r.rent]), [['3', 900000], ['3 (2)', 1000000]]);
  assert.match(t.warnings.join(), /trùng tên/);
});

/* ===== Các kiểu ghi gặp trong bảng thật ===== */
const HEAD = ['Phòng', 'Điện cũ', 'Nước cũ', 'Điện mới', 'Nước cũ 2', 'Tiền thiếu', 'Thành tiền', 'Ghi chú', 'Cột 2'];
const OLD_HEAD = ['Phòng', 'Điện cũ', 'Nước cũ', 'Điện mới', null, null, 'Tiền thiếu', 'Thành tiền', 'Ghi chú', 'Cột 2'];
const find = (t, name) => t.rooms.find(r => r.name === name);

test('cột nước mới tên “Nước cũ 2”, hoặc không có tên và nằm ngay sau Điện mới', () => {
  assert.equal(find(readTable([HEAD, [1, 100, 10, 120, 12, null, 990000, 'ck']]), '1').wNew, 12);
  const t = readTable([OLD_HEAD, [1, 100, 10, 120, 12, null, null, 990000, 'ck']]);
  assert.deepEqual([find(t, '1').wNew, find(t, '1').rent, t.water], [12, 900000, 15000]);
  assert.equal(find(readTable([['Phòng', 'Nước cũ', 'Điện mới', 'Thành tiền'], [1, 5, 7, 900000]]), '1').wNew, null, 'cột sau có tên thì không lấy');
});

test('“trống” ghi trong ô chỉ số là phòng trống, vẫn coi là có đồng hồ', () => {
  const t = readTable([HEAD, [1, 'trống', null, null, null, null, '#VALUE!', null, '#VALUE!'], [2, 50, 5, 'đang trống', null, null, '#VALUE!'], [3, 1, 1, 2, 2, null, 918000]]);
  assert.deepEqual(['1', '2', '3'].map(n => find(t, n).vacant), [true, true, false]);
  assert.deepEqual([find(t, '1').eOn, find(t, '1').wOn, find(t, '1').note], [true, true, ''], 'ô lỗi công thức không thành ghi chú');
  assert.match(t.warnings.join('\n'), /chưa có tiền phòng.*1, 2/);
  assert.doesNotMatch(t.warnings.join('\n'), /không có đồng hồ|chưa ghi số/);
});

test('ghi chú “r” là đã trả tiền mặt', () => {
  const r = find(readTable([HEAD, [1, 1, 1, 2, 2, null, 918000, 'r']]), '1');
  assert.deepEqual([r.paid, r.method, r.note], [918000, 'tm', '']);
});

test('chỉ số bị bỏ trống thì lấy số cũ từ trang của tháng trước trong cùng tệp', () => {
  const book = [
    { name: 'Tháng 9', rows: [HEAD, [1, 100, 10, 110, 11, null, 945000], [2, 200, 20, 210, 21, null, 1045000], [3, 'trống']] },
    { name: 'Ghi chú', rows: [['linh tinh']] },
    { name: 'Tháng 10', rows: [HEAD, [1, 110, 11, null, null, null, 405000], [2, 210, 21, 220, 22, null, 1045000], [3, null, null, null, null, null, 900000]] },
    { name: 'Tháng 11', rows: [HEAD, [1, null, null, null, null, null, 900000], [2, 'đang trống', null, null, null, null, '#VALUE!'], [3, null, null, null, null, null, 900000]] },
    { name: 'Tháng 12', rows: [HEAD, [1, 500, 50, 510, 51, null, 945000]] },
  ];
  const now = new Date(2026, 11, 27);
  const t = readTable(book[3].rows, earlierTables(book, '2026-11', now));
  const one = find(t, '1'), two = find(t, '2'), three = find(t, '3');
  assert.deepEqual([one.eOn, one.eOld, one.eNew, one.wOld, one.wNew], [true, 110, null, 11, null], 'không lấy của tháng sau');
  assert.deepEqual([two.eOld, two.wOld, two.vacant, two.rent], [220, 22, true, 1000000], 'phòng trống cũng giữ số và tiền phòng');
  assert.equal(three.eOn, false, 'không tháng nào có số thì là không có đồng hồ');
  const text = t.warnings.join('\n');
  assert.match(text, /lấy số cũ từ trang tháng trước: 1\./);
  assert.match(text, /chưa ghi số mới: 1\./i);
  assert.match(text, /không có đồng hồ: 3\./);
  assert.equal(parseData(structuredClone(tableToData(t, '2026-11'))).status, 'ok');
});

test('chỉ số âm viết dạng chữ (tệp .csv) không bị mất dấu trừ', () => {
  const t = readTable([['Phòng', 'Điện cũ', 'Nước cũ', 'Điện mới', 'Nước mới', 'Thành tiền'], ['1', '-20', '12', '50', '−3', '1000000']]);
  assert.deepEqual([t.rooms[0].eOld, t.rooms[0].eNew, t.rooms[0].wOld, t.rooms[0].wNew], [-20, 50, 12, null]);
});

test('chỉ số cũ âm thì giữ nguyên, chỉ số mới âm thì coi như chưa ghi và báo', () => {
  const t = readTable([HEAD, [1, -50, 10, 20, 12, null, 1140000], [2, 100, 10, -5, 12, null, 900000]]);
  const d = tableToData(t, '2026-12');
  assert.equal(parseData(JSON.parse(JSON.stringify(d))).status, 'ok', 'mở lại app vẫn đọc được');
  assert.deepEqual([find(t, '1').eOld, find(t, '1').rent, billOf(d, '2026-12', 'p1').total], [-50, 900000, 1140000]);
  assert.equal(find(t, '2').eNew, null);
  assert.match(t.warnings.join('\n'), /số mới âm.*2/);
});

/* Bảng không có cột Tiền điện, Tiền nước: chỉ còn Thành tiền để suy ra tiền phòng. */
const RENTS = [1300000, 900000, 900000, 1000000, 1200000, 850000];
const plain = (e, w, now, guard) => [HEAD, ...RENTS.map((rent, i) => {
  const eo = 1000 + 137 * i, wo = 100 + 13 * i, en = now ? eo + 21 + 7 * i : null, wn = now ? wo + 2 + i : null;
  const used = en == null ? (guard ? 0 : -eo * e - wo * w) : (en - eo) * e + (wn - wo) * w;
  return [i + 1, eo, wo, en, wn, i === 2 ? 500000 : null, rent + used + (i === 2 ? 500000 : 0)];
})];

test('chưa ghi số mới mà bảng không có cột Tiền điện, Tiền nước vẫn ra đúng tiền phòng', () => {
  assert.deepEqual(readTable(plain(3000, 15000, false)).rooms.map(r => r.rent), RENTS, 'công thức trừ thẳng, Thành tiền bị âm');
  assert.deepEqual(readTable(plain(3000, 15000, false, true)).rooms.map(r => r.rent), RENTS, 'công thức bỏ qua ô trống');
  const half = plain(3000, 15000, true).map((r, i) => (i % 2 ? r : plain(3000, 15000, false)[i]));
  assert.deepEqual(readTable(half).rooms.map(r => r.rent), RENTS, 'mới ghi được nửa dãy');
});

test('không có cột Tiền điện, Tiền nước thì suy ra giá sao cho tiền phòng tròn', () => {
  for (const [e, w] of [[3000, 15000], [3500, 15000], [2800, 12000], [4000, 20000]]) {
    const t = readTable(plain(e, w, true));
    assert.deepEqual([t.electric, t.water, t.rooms.map(r => r.rent)], [e, w, RENTS], `giá ${e}, ${w}`);
    assert.equal(/suy ra giá/.test(t.warnings.join('\n')), e !== 3000 || w !== 15000, 'giá khác mặc định thì nhắc xem lại');
  }
  const few = readTable(plain(3700, 11000, true).slice(0, 3));
  assert.deepEqual([few.electric, few.water], [3000, 15000], 'ít phòng quá thì không đoán');
  assert.match(few.warnings.join('\n'), /tiền phòng.*lẻ/i);
});

test('tiền phòng không tròn 50 nghìn thì chọn giá nào ra ít mức tiền phòng nhất', () => {
  const rents = [870000, 870000, 920000, 870000, 1130000, 920000, 870000, 920000];
  const t = readTable([HEAD, ...rents.map((rent, i) => {
    const e = 21 + 7 * i, w = 1 + (3 * i) % 7;
    return [i + 1, 500 + 40 * i, 60 + 9 * i, 500 + 40 * i + e, 60 + 9 * i + w, null, rent + e * 3500 + w * 18000];
  })]);
  assert.deepEqual([t.electric, t.water, t.rooms.map(r => r.rent)], [3500, 18000, rents]);
});

test('giá đoán ở trang tháng trước rồi dùng lại thì trang này cũng nhắc xem lại', () => {
  const t = readTable(plain(3500, 18000, true), [readTable(plain(3500, 18000, true))]);
  assert.deepEqual([t.electric, t.water], [3500, 18000]);
  assert.match(t.warnings.join('\n'), /suy ra giá.*Xem lại/);
  const known = [HEAD.concat('Tiền điện', 'Tiền nước'), [1, 0, 0, 10, 1, null, 953000, null, null, 35000, 18000]];
  assert.doesNotMatch(readTable(plain(3500, 18000, true), [readTable(known)]).warnings.join('\n'), /suy ra giá/, 'trang trước có cột tiền điện nước thì chắc chắn');
});

/* Phòng 3 chưa có số mới; hai phòng kia đã ghi, đều 900.000đ. */
const third = (...cells) => [HEAD, [1, 130, 12, 160, 14, null, 1020000], [2, 230, 22, 260, 24, null, 1020000], [3, ...cells]];

test('bảng ghi Thành tiền 0đ thì app không tự thêm tiền phòng', () => {
  const before = readTable([HEAD, [3, 1170, 314, 1200, 317, null, 1035000]]);
  for (const cells of [[1200, 317, null, null, null, 0], [1196, 316, null, null, null, 0], [1200, 317, 1200, 317, null, 0], [1200, 317, null, null, 500000, 500000]]) {
    for (const earlier of [[], [before]]) {
      const t = readTable(third(...cells), earlier), d = tableToData(t, '2026-12');
      assert.equal(find(t, '3').rent, 0, `${cells}`);
      assert.equal(billOf(d, '2026-12', 'p3').left, cells[4] ?? 0);
      assert.match(t.warnings.join('\n'), /chưa có tiền phòng.*3/);
    }
  }
  const empty = readTable(third(1200, 317, null, null, null, 0, 'trống'), [before]);
  assert.deepEqual([find(empty, '3').vacant, find(empty, '3').rent], [true, 900000], 'phòng trống thì nhớ tiền phòng của tháng trước, lúc có khách mới dùng');
  assert.equal(find(readTable(third(1200, 317, null, null, null, 0, 'trống')), '3').rent, 0);
});

test('chưa có số mới, công thức bỏ qua ô trống: tiền phòng lẻ 5 nghìn vẫn lấy đúng theo bảng', () => {
  const before = readTable([HEAD, [3, 300, 30, 330, 32, null, 1020000]]);
  for (const earlier of [[], [before]]) assert.equal(find(readTable(third(330, 32, null, null, null, 955000), earlier), '3').rent, 955000);
  const all = readTable([HEAD, [1, 130, 12, null, null, null, 955000], [2, 230, 22, null, null, null, 1255000], [3, 330, 32, null, null, null, 1105000]]);
  assert.deepEqual(all.rooms.map(r => r.rent), [955000, 1255000, 1105000]);
});

test('chưa có số mới, công thức trừ thẳng: đồng hồ mới số còn nhỏ thì Thành tiền chỉ hụt một ít', () => {
  const t = readTable([HEAD, [1, 1300, 216, null, null, null, 900000 - 7140000], [2, 20, 3, null, null, null, 900000 - 105000]]);
  assert.deepEqual(t.rooms.map(r => r.rent), [900000, 900000]);
});

test('có cột Tiền phòng mà cộng lại khác Thành tiền thì báo', () => {
  const head = ['Phòng', 'Điện cũ', 'Điện mới', 'Nước cũ', 'Nước mới', 'Tiền phòng', 'Rác', 'Thành tiền'];
  const t = readTable([head, [1, 0, 10, 0, 1, 900000, 20000, 965000], [2, 0, 10, 0, 1, 900000, null, 945000], [3, 0, null, 0, null, 900000, 20000, 920000]]);
  assert.match(t.warnings.join('\n'), /Phòng 1: .*khác cột Thành tiền/);
  assert.doesNotMatch(readTable([head, [1, 0, 10, 0, 1, 900000, null, 945000]]).warnings.join('\n'), /khác cột/);
});

/* ===== Nhập thêm khi sổ đang có ===== */
const FULL = ['Phòng', 'Điện cũ', 'Điện mới', 'Nước cũ', 'Nước mới', 'Tiền phòng', 'Tiền thiếu', 'Đã thu', 'Lưu ý'];
const page = (...rows) => readTable([FULL, ...rows]);
const NOV = () => page([1, 100, 130, 10, 12, 900000, null, 1020000], [2, 200, 230, 20, 22, 900000, null, null, 'có xe']);
const DEC = () => page([1, 130, 160, 12, 14, 900000, null, null], [2, 230, 260, 22, 24, 900000, 1020000, null]);
/* Còn thiếu lúc hết tháng, chưa kể tiền trả ở tháng sau. */
const lefts = (d, k) => Object.fromEntries(roomsIn(d, k).map(r => { const b = billOf(d, k, r.id); return [r.name, b.total - b.paid]; }));

test('nhập tháng sau vào sổ đang có: tháng cũ giữ nguyên, số cũ và nợ cũ nối với tháng trước', () => {
  const nov = { ...tableToData(NOV(), '2026-11'), name: 'Trọ A' }, before = structuredClone(nov);
  const d = mergeTable(nov, DEC(), '2026-12');
  assert.deepEqual(nov, before, 'không sửa dữ liệu cũ');
  assert.deepEqual(monthKeys(d), ['2026-11', '2026-12']);
  assert.deepEqual(d.months['2026-11'], nov.months['2026-11']);
  assert.equal(d.name, 'Trọ A');
  assert.deepEqual(d.rooms, nov.rooms, 'nhận ra phòng cũ theo tên');
  assert.deepEqual(lefts(d, '2026-12'), { 1: 1020000, 2: 2040000 });
  for (const b of Object.values(d.months['2026-12'].bills)) assert.deepEqual([b.eOld, b.wOld, b.debt], [undefined, undefined, undefined], 'trùng số tự lấy thì không ghim');
  assert.equal(parseData(structuredClone(d)).status, 'ok');
});

test('bảng ghi nợ khác với sổ thì theo bảng, kể cả khi bảng ghi không nợ', () => {
  const d = mergeTable(tableToData(NOV(), '2026-11'), page([1, 130, 160, 12, 14, 900000, 300000], [2, 230, 260, 22, 24, 900000, null]), '2026-12');
  assert.deepEqual(lefts(d, '2026-12'), { 1: 1320000, 2: 1020000 });
});

test('nhập thêm tháng cũ hơn thì tiền của các tháng đang có không đổi', () => {
  const dec = openNextMonth(tableToData(DEC(), '2026-12'));
  dec.months['2027-01'].bills.p1.eNew = 200;
  const was = ['2026-12', '2027-01'].map(k => lefts(dec, k));
  // Trang tháng 11 không ghi phòng 1 đã trả, còn trang tháng 12 ghi phòng 1 không nợ.
  const d = mergeTable(dec, page([1, 100, 130, 10, 12, 900000, null, null], [2, 200, 230, 20, 22, 900000, null, null]), '2026-11');
  assert.deepEqual(['2026-12', '2027-01'].map(k => lefts(d, k)), was);
  assert.equal(d.months['2026-12'].bills.p1.debt, 0, 'khác tháng trước nên phải ghim');
  assert.equal(d.months['2026-12'].bills.p2.debt, undefined, 'khớp tháng trước thì tự lấy');
});

test('nhập lại một tháng đang có thì chỉ thay tháng đó, tháng sau tính theo số mới', () => {
  const d = openNextMonth(mergeTable(tableToData(NOV(), '2026-11'), DEC(), '2026-12'));
  const n = mergeTable(d, page([1, 130, 170, 12, 14, 900000, null, null], [3, 0, 5, 0, 1, 800000, null, null]), '2026-12');
  assert.deepEqual(n.months['2026-11'], d.months['2026-11']);
  assert.deepEqual(roomsIn(n, '2026-12').map(r => r.name), ['1', '3']);
  assert.equal(new Set(n.rooms.map(r => r.id)).size, 3);
  assert.equal(billOf(n, '2027-01', 'p1').eOld, 170);
  assert.deepEqual(roomsIn(n, '2027-01').map(r => r.name), ['1', '2'], 'tháng sau vẫn đủ phòng như cũ');
});

test('hai phòng từng cùng tên thì lấy phòng của tháng gần nhất; ghi chú cũ không đè ghi chú mới', () => {
  let d = tableToData(NOV(), '2026-10');
  d = openNextMonth(d);
  d = removeRoom(d, '2026-11', 'p1');
  d.rooms.push({ id: 'p9', name: '1', note: 'khách mới' });
  d.months['2026-11'].bills.p9 = { ...structuredClone(d.months['2026-11'].bills.p2), rent: 700000 };
  const n = mergeTable(d, DEC(), '2026-12');
  assert.ok(n.months['2026-12'].bills.p9, 'phòng 1 của tháng 11 là p9');
  const old = mergeTable(d, page([2, 1, 2, 1, 2, 900000, null, null, 'ghi chú cũ']), '2026-09');
  assert.equal(old.rooms.find(r => r.id === 'p2').note, 'có xe');
});

test('nhập lùi dần, có phòng vắng mặt một tháng: tiền của các tháng đang có vẫn không đổi', () => {
  const dec = page([1, 160, 190, 14, 16, 900000, null, 1020000], [2, 545, 590, 53, 55, 900000, null, 1065000]);
  const nov = page([1, 130, 160, 12, 14, 900000, null, 1020000]); // phòng 2 trống, chủ trọ xóa dòng
  const oct = page([1, 100, 130, 10, 12, 900000, null, 1020000], [2, 500, 540, 50, 53, 900000, null, null]);
  let d = mergeTable(tableToData(dec, '2026-12'), nov, '2026-11');
  d = mergeTable(d, oct, '2026-10');
  assert.deepEqual(lefts(d, '2026-12'), { 1: 0, 2: 0 }, 'phòng 2 tháng 12 đã trả đủ, không gánh nợ tháng 10');
  assert.deepEqual(lefts(d, '2026-10'), { 1: 0, 2: 1065000 });
  const p2 = d.rooms.find(r => r.name === '2').id;
  assert.equal(billOf(d, '2026-12', p2).kwh, 45);
});

test('nhập lại một tháng thì vẫn nhớ khách nào trả phòng, khách nào mới vào, phiếu nào đã gửi', () => {
  const d = mergeTable(tableToData(NOV(), '2026-11'), DEC(), '2026-12');
  Object.assign(d.months['2026-12'].bills.p1, { leaving: true, sent: '2026-12-05', sentTotal: 1020000 });
  d.months['2026-12'].bills.p2.newTenant = true;
  const n = mergeTable(d, page([1, 130, 161, 12, 14, 900000, null, null], [2, 230, 260, 22, 24, 900000, null, null]), '2026-12').months['2026-12'].bills;
  assert.deepEqual([n.p1.leaving, n.p1.sent, n.p1.sentTotal, n.p1.eNew], [true, '2026-12-05', 1020000, 161]);
  assert.equal(n.p2.newTenant, true);
  const empty = mergeTable(d, readTable([[...FULL, 'Ghi chú'], [1, 130, 130, 12, 12, 900000, null, null, null, 'trống']]), '2026-12').months['2026-12'].bills;
  assert.deepEqual([empty.p1.vacant, empty.p1.leaving], [true, undefined], 'bảng đã ghi trống thì thôi');
});

test('bảng không có cột Tiền thiếu thì nợ cũ vẫn lấy từ tháng trước trong sổ', () => {
  const nov = tableToData(NOV(), '2026-11'), head = FULL.filter(h => h !== 'Tiền thiếu');
  const d = mergeTable(nov, readTable([head, [1, 130, 160, 12, 14, 900000, null], [2, 230, 260, 22, 24, 900000, null]]), '2026-12');
  assert.deepEqual(lefts(d, '2026-12'), { 1: 1020000, 2: 2040000 });
});

test('số cũ, nợ cũ trong bảng khác với tháng trước trong sổ thì nêu tên phòng', () => {
  const nov = tableToData(NOV(), '2026-11');
  const d = mergeTable(nov, page([1, 130, 160, 12, 14, 900000, 300000], [2, 235, 260, 22, 24, 900000, null], [7, 1, 2, 1, 2, 900000, 50000]), '2026-12');
  assert.deepEqual(mismatches(d, '2026-12'), { debt: ['1', '2'], old: ['2'] });
  assert.deepEqual(mismatches(mergeTable(nov, DEC(), '2026-12'), '2026-12'), { debt: [], old: [] });
  assert.deepEqual(mismatches(nov, '2026-11'), { debt: [], old: [] }, 'tháng đầu thì không có gì để so');
});

test('nhập lại một tháng không làm mất giá mới đã đặt cho tháng sau', () => {
  const d = tableToData(NOV(), '2026-11');
  d.months['2026-11'].next = { electric: 3500 };
  assert.deepEqual(mergeTable(d, NOV(), '2026-11').months['2026-11'].next, { electric: 3500 });
});

test('nhập lần lượt cả tệp ra cùng số tiền với nhập riêng từng trang', () => {
  const pages = [NOV(), DEC()], months = ['2026-11', '2026-12'];
  for (const order of [[0, 1], [1, 0]]) {
    const [a, b] = order;
    const d = mergeTable(tableToData(pages[a], months[a]), pages[b], months[b]);
    months.forEach((k, i) => assert.deepEqual(summary(d, k), summary(tableToData(pages[i], k), k), `thứ tự ${order}, tháng ${k}`));
  }
});

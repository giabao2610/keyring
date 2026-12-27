import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCRIPT, scriptUrl, pending, push } from '../google.js';
import { readTable, guessMonth, monthTable } from '../sheet.js';
import { addRooms, billOf, openNextMonth } from '../ledger.js';
import { freshData } from '../data.js';
import { fakeGoogle } from './google-gia.js';

const URL_ = 'https://script.google.com/macros/s/AKfycbx_abc-123/exec';
const now = new Date(2026, 11, 27, 8, 5);

function ledger() {
  const d = addRooms(freshData(), '2026-11', ['1+3', '2', '1-10', '=A1'], 900000);
  Object.assign(d.months['2026-11'].bills.p1, { eOld: 100, eNew: 150, wOld: 10, wNew: 12 });
  d.rooms[1].note = '=IMPORTXML("http://x")';
  return openNextMonth(d);
}
/* fetch giả: chuyển thẳng cho đoạn mã Apps Script. */
const through = (google, calls = []) => async (url, init) => {
  calls.push({ url, ...init });
  return new Response(google.post(init.body));
};
const names = google => google.sheets.map(s => s.name);

test('gửi mỗi tháng vào một trang riêng, xếp sau các trang có sẵn', async () => {
  const google = fakeGoogle(SCRIPT, { 'Tháng 11': [['Phòng'], [1]], 'Bản sao của Tháng 11': [['Phòng'], [2]] });
  const rec = await push({ url: URL_ }, ledger(), { now, post: through(google) });
  assert.deepEqual(names(google), ['Tháng 11', 'Bản sao của Tháng 11', 'Tháng 11-2026 (Keyring)', 'Tháng 12-2026 (Keyring)']);
  assert.deepEqual(google.sheets[0].cells, [['Phòng'], [1]]);
  assert.equal(rec.at, now.getTime());
  assert.equal(rec.error, '');
});

test('trang trên Google đọc lại bằng Nhập từ Excel ra đúng số liệu và đúng tháng', async () => {
  const d = ledger(), google = fakeGoogle(SCRIPT);
  await push({ url: URL_ }, d, { now, post: through(google) });
  const { name, cells } = google.sheets[0];
  assert.equal(guessMonth(name, now), '2026-11');
  const t = readTable(cells.map(r => r.map(v => (v === '' ? null : v))));
  assert.deepEqual(t.rooms.map(r => r.name).sort(), ['1+3', '1-10', '2', '=A1'].sort());
  const { eOld, eNew, wOld, wNew, rent } = t.rooms.find(r => r.name === '1+3');
  assert.deepEqual({ eOld, eNew, wOld, wNew, rent }, { eOld: 100, eNew: 150, wOld: 10, wNew: 12, rent: 900000 });
  assert.equal(cells.at(-1)[6], billOf(d, '2026-11', 'p1').total + 3 * 900000);
});

test('tên phòng và ghi chú không bao giờ thành công thức hay ngày tháng', async () => {
  const google = fakeGoogle(SCRIPT);
  await push({ url: URL_ }, ledger(), { now, post: through(google) });
  for (const s of google.sheets) for (const v of s.cells.flat()) assert.ok(v === null || typeof v !== 'object', `ô bị hiểu sai: ${JSON.stringify(v)}`);
});

test('dòng đầu trang ghi giờ cập nhật và dặn đừng sửa ở đó', async () => {
  const google = fakeGoogle(SCRIPT);
  await push({ url: URL_ }, ledger(), { now, post: through(google) });
  assert.match(google.sheets[0].cells[0][0], /08:05 ngày 27\/12\/2026.*ghi đè/);
  assert.equal(google.sheets[0].frozen, 2);
  assert.equal(google.sheets[0].formats[7], '#,##0');
});

test('gửi lại thì ghi đè trang cũ, không để sót phòng đã xóa', async () => {
  const google = fakeGoogle(SCRIPT), d = ledger();
  const rec = await push({ url: URL_ }, d, { now, post: through(google) });
  const rows = google.sheets[1].cells.length;
  delete d.months['2026-12'].bills.p4;
  await push(rec, d, { now, post: through(google) });
  assert.equal(google.sheets.length, 2);
  assert.equal(google.sheets[1].cells.length, rows - 1);
});

test('chỉ gửi tháng có thay đổi, trừ khi được bảo gửi lại hết', async () => {
  const google = fakeGoogle(SCRIPT), d = ledger(), calls = [];
  const sent = () => JSON.parse(calls.at(-1).body).sheets.map(s => s.name);
  let rec = await push({ url: URL_ }, d, { now, post: through(google, calls) });
  assert.deepEqual(pending(d, rec), []);
  d.months['2026-12'].bills.p2.payments.push({ amount: 500000, method: 'tm', date: '2026-12-27' });
  assert.deepEqual(pending(d, rec), ['2026-12']);
  rec = await push(rec, d, { now, post: through(google, calls) });
  assert.deepEqual(sent(), ['Tháng 12-2026 (Keyring)']);
  // Trả muộn vào tháng cũ thì nợ của tháng sau cũng đổi theo.
  d.months['2026-11'].bills.p2.payments.push({ amount: 100000, method: 'ck', date: '2026-12-27' });
  assert.deepEqual(pending(d, rec), ['2026-11', '2026-12']);
  rec = await push(rec, d, { now, post: through(google, calls) });
  const before = calls.length;
  await push(rec, d, { now, post: through(google, calls) });
  assert.equal(calls.length, before);
  await push(rec, d, { all: true, now, post: through(google, calls) });
  assert.equal(sent().length, 2);
});

test('chưa có tháng nào vẫn thử được đường nối', async () => {
  const google = fakeGoogle(SCRIPT);
  const rec = await push({ url: URL_ }, freshData(), { all: true, now, post: through(google) });
  assert.equal(rec.error, '');
  assert.equal(google.sheets.length, 0);
});

test('gửi hỏng thì giữ nguyên phần chưa gửi để lần sau gửi lại', async () => {
  const d = ledger();
  const fails = [
    [async () => { throw new TypeError('Failed to fetch'); }, /Bất kỳ ai/],
    [async () => { throw new DOMException('hết giờ', 'TimeoutError'); }, /quá lâu/],
    [async () => new Response('<html>Đăng nhập</html>'), /không phải của app/],
    [async () => new Response('{"ok":false,"error":"You do not have permission"}'), /You do not have permission/],
  ];
  for (const [post, message] of fails) {
    const rec = await push({ url: URL_, at: 5, sent: {} }, d, { now, post });
    assert.match(rec.error, message);
    assert.equal(rec.at, 5);
    assert.deepEqual(pending(d, rec), ['2026-11', '2026-12']);
  }
});

test('đoạn mã chỉ ghi vào trang của app và chỉ xin quyền với đúng bảng tính đó', () => {
  const google = fakeGoogle(SCRIPT, { 'Tháng 11': [['Phòng'], [1]] });
  const reply = JSON.parse(google.post(JSON.stringify({ sheets: [{ name: 'Tháng 11', rows: [['x']], head: 1, money: [] }] })));
  assert.equal(reply.ok, false);
  assert.deepEqual(google.sheets[0].cells, [['Phòng'], [1]]);
  assert.equal(JSON.parse(google.post('hỏng')).ok, false);
  assert.match(SCRIPT, /@OnlyCurrentDoc/);
  assert.doesNotMatch(SCRIPT, /doGet|openById|deleteSheet/);
});

test('ai có link cũng không chèn được công thức để đọc các trang khác', () => {
  const google = fakeGoogle(SCRIPT, { 'Tháng 11': [['Phòng'], [1]] });
  const rows = [["=IMPORTXML(\"http://x/\"&'Tháng 11'!A1)", '+A1', "'=A1", ['=A1'], { a: 1 }, true], ['Phòng', '1-10', '', null, 0, -1.5]];
  const reply = JSON.parse(google.post(JSON.stringify({ sheets: [{ name: 'Tháng 12 (Keyring)', rows, head: 1, money: [] }] })));
  assert.equal(reply.ok, true);
  const [first, second] = google.sheets[1].cells;
  assert.deepEqual(first.map(v => typeof v), Array(6).fill('string'), JSON.stringify(first));
  assert.deepEqual(first.slice(0, 3), [rows[0][0], '+A1', '=A1']);
  assert.deepEqual(second, ['Phòng', '1-10', '', '', 0, -1.5]);
});

test('trang trên Google bị xóa bớt dòng, bớt cột thì vẫn ghi được', async () => {
  const google = fakeGoogle(SCRIPT), d = ledger();
  await push({ url: URL_ }, d, { now, post: through(google) });
  Object.assign(google.sheets[0], { rows: 2, cols: 3 });
  const rec = await push({ url: URL_ }, d, { all: true, now, post: through(google) });
  assert.equal(rec.error, '');
  assert.equal(google.sheets[0].cells.length, monthTable(d, '2026-11').length + 1);
});

test('gửi dạng chữ thường, không kèm tài khoản, để trình duyệt cho qua', async () => {
  const calls = [];
  await push({ url: URL_ }, ledger(), { now, post: through(fakeGoogle(SCRIPT), calls) });
  const [{ url, method, headers, credentials, keepalive }] = calls;
  assert.deepEqual({ url, method, headers, credentials, keepalive }, { url: URL_, method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit', keepalive: true });
});

test('nhận đúng link ứng dụng web, link khác thì nói rõ sai ở đâu', () => {
  assert.equal(scriptUrl(`  ${URL_}?x=1 `).url, URL_);
  assert.equal(scriptUrl('https://script.google.com/a/macros/tro.vn/s/AKfy_1/exec').url, 'https://script.google.com/a/macros/tro.vn/s/AKfy_1/exec');
  // Google để nút chép ID triển khai ngay trên nút chép link, nên chép nhầm ID cũng nhận.
  const id = `AKfycb${'x_-9'.repeat(16)}`;
  assert.equal(scriptUrl(` ${id} `).url, `https://script.google.com/macros/s/${id}/exec`);
  assert.match(scriptUrl('https://docs.google.com/spreadsheets/d/abc/edit#gid=0').error, /link bảng tính/);
  assert.match(scriptUrl('https://script.google.com/macros/s/AKfy/dev').error, /\/exec/);
  assert.match(scriptUrl('https://script.google.com/home/projects/abc/edit').error, /\/exec/);
  for (const bad of ['', 'abc', 'http://script.google.com/macros/s/a/exec', 'https://script.google.com.xau.vn/macros/s/a/exec', 'javascript:alert(1)']) {
    assert.ok(scriptUrl(bad).error, bad);
    assert.equal(scriptUrl(bad).url, undefined);
  }
});

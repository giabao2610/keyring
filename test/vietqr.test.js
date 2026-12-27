import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc16, vietqr, BANKS } from '../vietqr.js';
import { qrMatrix } from '../qr.js';

/* Chuỗi mẫu trong tài liệu VietQR của NAPAS. */
const NAPAS = '00020101021238570010A00000072701270006970403011300110123456780208QRIBFTTA530370454061800005802VN62340107NPS68690819thanh toan don hang63042E2E';

test('mã kiểm CRC khớp mẫu của NAPAS', () => {
  assert.equal(crc16(NAPAS.slice(0, -4)), '2E2E');
});

test('chuỗi VietQR khớp mẫu của NAPAS (trừ mã đơn hàng mà app không dùng)', () => {
  const ours = vietqr({ bin: '970403', account: '0011012345678', amount: 180000, memo: 'thanh toan don hang' });
  assert.equal(ours.slice(0, 96), NAPAS.slice(0, 96));
  assert.ok(ours.includes('62230819thanh toan don hang6304'));
  assert.equal(crc16(ours.slice(0, -4)), ours.slice(-4));
});

test('không có số tiền thì là mã dùng nhiều lần, khách tự nhập tiền', () => {
  const s = vietqr({ bin: '970436', account: '123' });
  assert.ok(s.startsWith('000201010211'));
  assert.ok(!/530370454/.test(s));
});

test('nội dung chuyển khoản bỏ dấu và cắt còn 25 ký tự', () => {
  const s = vietqr({ bin: '970436', account: '123', amount: 1000, memo: 'Phòng đầu dãy số một tháng mười hai' });
  assert.ok(s.includes('0825Phong dau day so mot than'));
});

test('danh sách ngân hàng: mã 6 số, không trùng', () => {
  assert.ok(BANKS.length > 30);
  assert.ok(BANKS.every(([bin]) => /^\d{6}$/.test(bin)));
  assert.equal(new Set(BANKS.map(b => b[0])).size, BANKS.length);
});

test('ma trận QR đúng khuôn: vuông, đủ ba ô định vị', () => {
  const m = qrMatrix(NAPAS);
  assert.equal((m.length - 17) % 4, 0);
  assert.ok(m.every(row => row.length === m.length));
  const finder = (r, c) => m.slice(r, r + 7).map(row => row.slice(c, c + 7).map(Number).join('')).join('/');
  const shape = '1111111/1000001/1011101/1011101/1011101/1000001/1111111';
  const n = m.length;
  for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) assert.equal(finder(r, c), shape);
});

test('nội dung quá dài thì báo lỗi thay vì ra mã sai', () => {
  assert.throws(() => qrMatrix('x'.repeat(400)), /quá dài/);
});

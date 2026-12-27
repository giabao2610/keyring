import { test } from 'node:test';
import assert from 'node:assert/strict';
import { money, moneyInput, parseMoney, parseCount, parsePrice, monthLabel, shiftMonth, ascii } from '../format.js';

test('hiện tiền kiểu Việt Nam', () => {
  assert.equal(money(2345000), '2.345.000đ');
  assert.equal(money(-100000), '-100.000đ');
});

test('gõ tiền: dưới 10.000 là nghìn đồng, có dấu ngăn hàng nghìn hay không cũng vậy', () => {
  const cases = {
    900: 900000, 1200: 1200000, 1300: 1300000, '1.300': 1300000, '1,300': 1300000, 35000: 35000, '35.000': 35000,
    '1.300.000': 1300000, '1,300,000': 1300000, '2.700.000 đ': 2700000, '50k': 50000, '1.300k': 1300000,
    '1tr2': 1200000, '1,5tr': 1500000, '1.250tr': 1250000, '35,5': 35500, 0: 0,
  };
  for (const [text, n] of Object.entries(cases)) assert.equal(parseMoney(text), n, text);
  for (const bad of ['', '  ', 'abc', '1..2', '1.30.000', null]) assert.equal(parseMoney(bad), null, String(bad));
});

test('khoản lẻ dưới 10.000đ thì ghi kèm đ hoặc k', () => {
  const cases = { '5.000đ': 5000, '5000 đ': 5000, '500đ': 500, '5k': 5000 };
  for (const [text, n] of Object.entries(cases)) assert.equal(parseMoney(text), n, text);
  assert.deepEqual([5000, 500, 9999, 10000, 0].map(moneyInput), ['5.000đ', '500đ', '9.999đ', '10.000', '0']);
});

test('số tiền hiện trong ô đọc lại vẫn đúng', () => {
  for (const n of [0, 500, 1000, 5000, 9999, 10000, 20258, 900000, 2345000]) assert.equal(parseMoney(moneyInput(n)), n);
});

test('chỉ số đồng hồ: đọc đúng nguyên số', () => {
  assert.equal(parseCount('1234'), 1234);
  assert.equal(parseCount('3.000'), 3000);
  assert.equal(parseCount('0'), 0);
  assert.equal(parseCount(''), null);
});

test('đơn giá điện nước: 3,5 và 15 là nghìn đồng', () => {
  const cases = { 3500: 3500, '3.500': 3500, '3,500': 3500, '3,5': 3500, 3.5: 3500, '3k5': 3500, '3,5k': 3500, 15: 15000, '15.000 đ': 15000, '12.500đ': 12500, 0: 0 };
  for (const [text, n] of Object.entries(cases)) assert.equal(parsePrice(text), n, text);
  for (const bad of ['', 'abc', '3,5,1', '-3', null]) assert.equal(parsePrice(bad), null, String(bad));
});

test('tháng', () => {
  assert.equal(monthLabel('2026-02'), '2/2026');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});

test('bỏ dấu cho nội dung chuyển khoản', () => {
  assert.equal(ascii('Phòng Đầu 1+3'), 'Phong Dau 1 3');
});

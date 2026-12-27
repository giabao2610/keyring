/* Mã VietQR (chuẩn EMVCo + NAPAS), tạo ngay trên máy: số tài khoản và số tiền không gửi đi đâu.
   Mỗi trường là: 2 số mã trường + 2 số độ dài + nội dung. */
import { ascii } from './format.js';

export const MEMO_MAX = 25;
export const memoText = text => ascii(text).slice(0, MEMO_MAX).trim();

const field = (id, value) => id + String(value.length).padStart(2, '0') + value;

/* CRC-16/CCITT-FALSE. */
export function crc16(text) {
  let crc = 0xFFFF;
  for (const ch of text) {
    crc ^= ch.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xFFFF;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function vietqr({ bin, account, amount = 0, memo = '' }) {
  const to = field('00', bin) + field('01', account);
  const note = memoText(memo);
  const body = field('00', '01')
    + field('01', amount ? '12' : '11') // 12: mã dùng một lần, có sẵn số tiền
    + field('38', field('00', 'A000000727') + field('01', to) + field('02', 'QRIBFTTA'))
    + field('53', '704')
    + (amount ? field('54', String(amount)) : '')
    + field('58', 'VN')
    + (note ? field('62', field('08', note)) : '')
    + '6304';
  return body + crc16(body);
}

/* [mã BIN, tên], lấy từ api.vietqr.io/v2/banks ngày 27/12/2026: các nơi nhận được chuyển khoản qua QR. */
export const BANKS = [
  ['970436', 'Vietcombank'], ['970415', 'VietinBank'], ['970418', 'BIDV'], ['970405', 'Agribank'],
  ['970422', 'MB Bank'], ['970407', 'Techcombank'], ['970416', 'ACB'], ['970432', 'VPBank'],
  ['970423', 'TPBank'], ['970403', 'Sacombank'], ['970437', 'HDBank'], ['970441', 'VIB'],
  ['970443', 'SHB'], ['970431', 'Eximbank'], ['970426', 'MSB'], ['970448', 'OCB'],
  ['970449', 'LPBank'], ['970440', 'SeABank'], ['970425', 'ABBANK'], ['970409', 'Bac A Bank'],
  ['970438', 'BaoViet Bank'], ['970454', 'BVBank (Bản Việt)'], ['546034', 'CAKE'], ['970444', 'CBBank'],
  ['422589', 'CIMB'], ['970446', 'Co-opBank'], ['970434', 'Indovina Bank'], ['668888', 'KBank'],
  ['970452', 'KienlongBank'], ['970414', 'MBV'], ['971025', 'MoMo'], ['970428', 'Nam A Bank'],
  ['970419', 'NCB'], ['970430', 'PGBank'], ['970412', 'PVcomBank'], ['970400', 'Saigonbank'],
  ['970429', 'SCB'], ['970424', 'Shinhan Bank'], ['963388', 'Timo'], ['546035', 'Ubank'],
  ['970427', 'VietABank'], ['970433', 'VietBank'], ['970457', 'Woori Bank'],
];
export const bankName = bin => BANKS.find(b => b[0] === bin)?.[1] ?? '';

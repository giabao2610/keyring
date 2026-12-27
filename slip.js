/* Nội dung phiếu tiền trọ của một phòng, dùng chung cho màn hình, ảnh và tin nhắn chữ. */
import { money, monthLabel } from './format.js';
import { billOf, isReady } from './ledger.js';
import { vietqr, memoText, bankName } from './vietqr.js';

export const memoOf = (room, month) => memoText(`Phong ${room.name} T${monthLabel(month).replace('/', ' ')}`);

const minus = (now, old) => (old < 0 ? `${now} + ${-old}` : `${now} − ${old}`);

/* Các dòng tiền. Khoản nào chưa tính được (chưa ghi số) thì không có dòng đó. */
export function linesOf(b) {
  const lines = b.vacant ? [] : [{ name: 'Tiền phòng', amount: b.rent }];
  if (b.kwh != null) lines.push({ name: 'Tiền điện', amount: b.eAmount, how: `${minus(b.eNew, b.eOld)} = ${b.kwh} số × ${money(b.electric)}` });
  if (b.m3 != null) lines.push({ name: 'Tiền nước', amount: b.wAmount, how: `${minus(b.wNew, b.wOld)} = ${b.m3} khối × ${money(b.water)}` });
  lines.push(...b.extras.map(x => ({ name: x.name || 'Khoản khác', amount: x.amount })));
  if (b.debt) lines.push({ name: b.debt > 0 ? 'Nợ cũ' : 'Tháng trước trả dư', amount: b.debt });
  if (b.paid) lines.push({ name: 'Đã trả', amount: -b.paid });
  if (b.later) lines.push({ name: b.moved ? 'Chuyển sang tháng sau' : 'Trả ở tháng sau', amount: -b.later });
  return lines;
}

export function totalOf(b) {
  if (b.left < 0) return { totalLabel: 'Trả dư', total: -b.left };
  const got = b.paid + b.later;
  if (got && b.left === 0 && !b.moved) return { totalLabel: 'Đã trả đủ', total: 0 };
  return { totalLabel: got ? 'Còn phải trả' : 'Tổng cộng', total: b.left };
}

/* Đã gửi phiếu rồi tiền mới đổi (sửa số, đổi giá, thêm khoản): phiếu khách đang cầm bị sai. Khách trả bớt thì không tính. */
export const isStale = b => !!b.sent && b.sentTotal != null && b.sentTotal !== b.total && b.left > 0;

/* null nếu chưa ghi đủ số điện nước. */
export function slipOf(data, month, id) {
  const b = billOf(data, month, id);
  if (!isReady(b)) return null;
  const { bin, account, holder } = data.bank;
  const memo = memoOf(b.room, month);
  return {
    title: `Phòng ${b.room.name}`,
    month: monthLabel(month),
    place: data.name,
    rows: linesOf(b),
    ...totalOf(b),
    bank: bin && account && b.left > 0
      ? { name: bankName(bin), account, holder, memo, qr: vietqr({ bin, account, amount: b.left, memo }) }
      : null,
  };
}

export function slipText(s) {
  const lines = [
    `${s.title.toUpperCase()}, TIỀN TRỌ THÁNG ${s.month}`,
    ...s.rows.map(r => `- ${r.name}: ${r.how ? `${r.how} = ` : ''}${money(r.amount)}`),
    `${s.totalLabel.toUpperCase()}: ${money(s.total)}`,
  ];
  if (s.bank) {
    lines.push('', `Chuyển khoản: ${[`${s.bank.name} ${s.bank.account}`, s.bank.holder].filter(Boolean).join(', ')}`, `Nội dung: ${s.bank.memo}`);
  }
  return lines.join('\n');
}

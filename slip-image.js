/* Vẽ phiếu thành ảnh PNG bằng canvas, cùng kiểu với phiếu của Rently (tien-tro). Nội dung do slip.js soạn. */
import { money } from './format.js';
import { qrMatrix } from './qr.js';

// Ảnh luôn nền sáng, không đổi theo giao diện tối.
const PAPER = { bg: '#F3F1F8', ink: '#2C1838', soft: '#655672', rule: '#CFC8DA', accent: '#7B2D5E' };
const BODY = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const DISPLAY = '"Keyring Figures", "Cormorant Garamond", Georgia, "Times New Roman", serif';
const FONT = {
  title: `600 44px ${DISPLAY}`, total: `600 52px ${DISPLAY}`, account: `600 28px ${DISPLAY}`,
  body: `400 17px ${BODY}`, amount: `500 17px ${BODY}`, strong: `600 17px ${BODY}`, small: `400 14px ${BODY}`,
};
const W = 540, PAD = 36, SCALE = 2, RIGHT = W - PAD;

/* Nạp sẵn phông, để lúc bấm gửi chữ trong ảnh đúng phông. */
export function preloadFonts() {
  for (const font of Object.values(FONT)) document.fonts.load(font, 'Phòng tiền điện nước nợ cũ 0123456789đ').catch(() => {});
}

function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/* Mã QR kèm viền trắng 4 ô. Mỗi ô là một số nguyên điểm ảnh để cạnh không bị nhòe. Trả về bề rộng. */
export function drawQr(ctx, text, x, y, width, scale = SCALE) {
  const m = qrMatrix(text);
  const n = m.length + 8;
  const cell = Math.floor(width * scale / n) / scale;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, cell * n, cell * n);
  ctx.fillStyle = '#000000';
  m.forEach((row, r) => row.forEach((on, c) => { if (on) ctx.fillRect(x + (c + 4) * cell, y + (r + 4) * cell, cell, cell); }));
  return cell * n;
}

/* Trả về chiều cao ảnh. Chạy hai lượt: lượt đầu trên canvas nháp để đo, lượt sau vẽ thật. */
function layout(ctx, s) {
  const text = (str, x, y, font, color = PAPER.ink, align = 'left', width = Infinity) => {
    Object.assign(ctx, { font, fillStyle: color, textAlign: align });
    ctx.fillText(width === Infinity ? str : fit(ctx, str, width), x, y);
    return ctx.measureText(str).width;
  };
  const rule = y => { ctx.fillStyle = PAPER.ink; ctx.fillRect(PAD, y, RIGHT - PAD, 2); };

  let y = PAD + 14;
  text([`Tiền trọ tháng ${s.month}`, s.place].filter(Boolean).join(', '), PAD, y, FONT.small, PAPER.soft, 'left', RIGHT - PAD);
  y += 42;
  text(s.title, PAD, y, FONT.title, PAPER.ink, 'left', RIGHT - PAD);
  y += 18;
  rule(y);
  y += 16;

  for (const row of s.rows) {
    y += 19;
    const used = text(money(row.amount), RIGHT, y, FONT.amount, PAPER.ink, 'right');
    text(row.name, PAD, y, FONT.body, PAPER.ink, 'left', RIGHT - PAD - used - 24);
    if (row.how) { y += 21; text(row.how, PAD, y, FONT.small, PAPER.soft); }
    y += 13;
  }

  y += 4;
  rule(y);
  y += 56;
  text(money(s.total), RIGHT, y, FONT.total, PAPER.accent, 'right');
  text(s.totalLabel, PAD, y, FONT.strong);

  if (s.bank) {
    y += 32;
    const side = drawQr(ctx, s.bank.qr, PAD, y, 200);
    const x = PAD + side + 22, width = RIGHT - x;
    text('Quét mã để chuyển khoản', x, y + 26, FONT.small, PAPER.soft, 'left', width);
    text(s.bank.name, x, y + 60, FONT.strong, PAPER.ink, 'left', width);
    text(s.bank.account, x, y + 90, FONT.account, PAPER.ink, 'left', width);
    text(s.bank.holder, x, y + 116, FONT.small, PAPER.ink, 'left', width);
    text('Nội dung', x, y + 150, FONT.small, PAPER.soft, 'left', width);
    text(s.bank.memo, x, y + 173, FONT.body, PAPER.ink, 'left', width);
    y += side;
  }
  return y + PAD;
}

/* Tạo ảnh đồng bộ (toDataURL) để lệnh chia sẻ hay chép vẫn nằm trong cú bấm của người dùng: Safari đòi điều này. */
export function slipImage(slip) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const height = Math.ceil(layout(ctx, slip));
  canvas.width = W * SCALE;
  canvas.height = height * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = PAPER.bg;
  ctx.fillRect(0, 0, W, height);
  layout(ctx, slip);
  const url = canvas.toDataURL('image/png');
  const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
  return { url, blob: new Blob([bytes], { type: 'image/png' }) };
}

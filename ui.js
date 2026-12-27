/* Tiện ích giao diện dùng chung: tạo phần tử, thông báo, bảng trượt, xuất tệp. */

export const $ = sel => document.querySelector(sel);

/* Chữ luôn đi qua textContent, vì tên phòng, ghi chú có thể đến từ tệp lạ. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'data') Object.assign(node.dataset, v);
    else if (k.startsWith('aria-') || k === 'role') node.setAttribute(k, v);
    else node[k] = v;
  }
  node.append(...children.filter(c => c != null && c !== false && c !== ''));
  return node;
}

/* ===== Thông báo ===== */
const toast = $('#toast'), toastMsg = $('#toast-msg'), toastBtn = $('#toast-btn');
let timer = 0, action = null, shownAt = 0;

export const toastShown = () => toast.classList.contains('is-shown');

export function hideToast() {
  clearTimeout(timer);
  toast.classList.remove('is-shown');
  toastBtn.hidden = true;
  action = null;
}

/* Hoàn tác trả cả sổ về lúc trước. Sổ vừa có thay đổi khác thì bỏ nút đó, kẻo bấm vào mất luôn việc vừa làm. */
export function dropUndo() { if (action?.undo) hideToast(); }

/* next: { label, run, undo } là nút trên thông báo (Hoàn tác, Sao lưu, Tải lại).
   Bảng trượt đang mở khóa mọi thứ bên ngoài nó, nên thông báo phải nằm bên trong bảng mới bấm được. */
export function notify(msg, next = null, ms = next ? 8000 : 5000) {
  clearTimeout(timer);
  const host = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  if (toast.parentNode !== host) host.append(toast);
  action = next;
  toastBtn.hidden = !next;
  toastBtn.textContent = next?.label ?? '';
  toastMsg.textContent = msg;
  toast.classList.add('is-shown');
  shownAt = performance.now();
  timer = setTimeout(hideToast, ms);
}

toastBtn.addEventListener('click', () => {
  if (performance.now() - shownAt < 400) return; // cú chạm thứ hai của một lần chạm đúp, không phải muốn bấm nút này
  const a = action;
  hideToast();
  screenMoved();
  a?.run();
});

/* ===== Bấm đúp ===== */
/* Cú đầu mở hay đóng một bảng, sang trang khác, cuộn đi chỗ khác, thì cú sau rơi trúng thứ vừa hiện ra ở đúng chỗ đó: có khi
   là nút ghi thu, nút xóa, hay ô số của phòng khác. Bỏ cú sau. Bấm nhanh ở chỗ khác thì vẫn nhận. */
let tap = null;
const isEcho = e => tap && (tap.moved || e.target.closest('dialog') !== tap.layer)
  && e.timeStamp - tap.time < 500 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 20;

/* Gọi khi cú bấm vừa rồi làm đổi thứ nằm dưới con trỏ mà không mở hay đóng bảng nào. */
export function screenMoved() { if (tap) tap.moved = true; }

document.addEventListener('mousedown', e => { if (isEcho(e)) e.preventDefault(); }, true); // ô số nhận con trỏ từ lúc ấn xuống
document.addEventListener('click', e => {
  if (!e.detail) return; // bấm bằng phím, hoặc code tự bấm
  if (isEcho(e)) { e.stopImmediatePropagation(); e.preventDefault(); return; }
  tap = { layer: e.target.closest('dialog'), time: e.timeStamp, x: e.clientX, y: e.clientY };
}, true);

/* ===== Bảng trượt ===== */
/* Bấm trúng chính <dialog> nghĩa là bấm vào nền tối bên ngoài, nhưng phải đặt xuống ở đó: kéo chuột từ trong ra, hoặc nút
   vừa ấn biến mất, thì trình duyệt cũng báo là bấm trúng <dialog>. */
let pressed = null;
document.addEventListener('pointerdown', e => { pressed = e.target; }, true);

for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', e => { if ((e.target === d && pressed === d) || e.target.closest('[data-close]')) d.close(); });
  d.addEventListener('close', () => { if (d.contains(toast)) document.body.append(toast); });
}

export function openSheet(dialog) {
  if (dialog.open) return;
  dialog.tabIndex = -1;
  dialog.showModal();
  dialog.focus(); // mặc định trình duyệt chọn nút đầu tiên, là nút Đóng
  dialog.scrollTop = 0;
}

/* Hỏi trước khi làm. notes: những gì sẽ xảy ra. choices: [[chữ trên nút, việc làm]], đóng bảng là không làm gì. */
export function ask(title, notes, choices) {
  $('#ask-title').textContent = title;
  $('#ask-notes').replaceChildren(...notes.filter(Boolean).map(t => el('li', {}, t)));
  $('#ask-choices').replaceChildren(...choices.filter(Boolean).map(([label, run], i) => el('button', {
    class: `btn ${i ? '' : 'btn-main'}`, type: 'button', onclick: () => { $('#ask').close(); run(); },
  }, label)));
  openSheet($('#ask'));
}

/* ===== Xuất tệp, chép ===== */
export const isTouch = () => window.matchMedia('(pointer: coarse)').matches;
export const canShare = file => !!navigator.canShare?.({ files: [file] });

/* Trả về 'shared', 'cancelled' hoặc 'failed'. Phải gọi ngay trong cú bấm. */
export async function shareFile(file) {
  try {
    await navigator.share({ files: [file] });
    return 'shared';
  } catch (err) {
    return err?.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}

export function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000); // thu hồi sớm quá thì Safari tải hỏng
}

/* Điện thoại: bảng Chia sẻ, để chọn "Lưu vào Tệp" hoặc gửi đi. Máy tính: tải xuống. false nếu người dùng hủy. */
export async function saveFile(file) {
  if (isTouch() && canShare(file)) {
    const result = await shareFile(file);
    if (result !== 'failed') return result === 'shared';
  }
  downloadFile(file);
  return true;
}

export async function copy(write) {
  try { await write(); return true; } catch { return false; }
}

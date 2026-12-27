import { STORE_KEY, BACKUP_KEY, freshData, parseData, backupReminder } from './data.js';
import { num, money, moneyInput, parseMoney, parseCount, parsePrice, monthLabel, shiftMonth, monthOf, dayOf, dayLabel, ascii } from './format.js';
import {
  billOf, summary, arrears, spike, isReady, roomsIn, monthKeys, latestMonth, dueMonth,
  openNextMonth, dropLatestMonth, editsIn, addRooms, removeRoom, roomNames, moveIn, stay, monthBefore, vacantAfter,
} from './ledger.js';
import { slipOf, slipText, linesOf, totalOf, isStale } from './slip.js';
import { slipImage, drawQr, preloadFonts } from './slip-image.js';
import { BANKS, vietqr } from './vietqr.js';
import { readXlsx, writeXlsx, parseCsv } from './xlsx.js';
import { readTable, earlierTables, tableToData, mergeTable, mismatches, monthTable, guessMonth, MONEY_COLUMNS } from './sheet.js';
import { GOOGLE_KEY, SCRIPT, scriptUrl, pending, push } from './google.js';
import { sampleData } from './sample.js';
import { $, el, notify, hideToast, dropUndo, toastShown, screenMoved, openSheet, ask, isTouch, canShare, shareFile, saveFile, copy } from './ui.js';

const today = () => dayOf(new Date());
const thisMonth = () => monthOf(new Date());
const shortMonth = ym => Number(ym.slice(5));

const installed = window.matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
/* Safari, và mọi trình duyệt trên iPhone, xóa dữ liệu của trang không được đụng tới sau 7 ngày dùng trình duyệt.
   Sổ này có khi cả tháng mới mở. App đã thêm vào màn hình chính thì không bị. */
const erasable = navigator.vendor.startsWith('Apple') && !installed;

/* ===== Dữ liệu trên máy ===== */
const NEWER = 'Dữ liệu này do bản mới hơn của app tạo. Mở lại app khi có mạng để cập nhật.';
let blocked = false; // dữ liệu do bản mới hơn ghi: chỉ báo, không ghi đè
let seen = null; // sổ đọc hoặc ghi gần nhất ở cửa sổ này, để biết cửa sổ khác vừa ghi

const stored = () => { try { return localStorage.getItem(STORE_KEY); } catch { return null; } }; // trình duyệt có thể chặn bộ nhớ

function load() {
  const raw = seen = stored();
  if (raw === null) return freshData();
  let parsed = { status: 'invalid' };
  try { parsed = parseData(JSON.parse(raw)); } catch { /* báo bên dưới */ }
  if (parsed.status === 'ok') return parsed.data;
  if (parsed.status === 'newer') {
    blocked = true;
    notify(NEWER, null, 15000);
  } else {
    try { localStorage.setItem(`${STORE_KEY}:hong-${Date.now()}`, raw); } catch { /* hết chỗ thì thôi */ }
    notify('Dữ liệu trên máy bị hỏng, app đã cất riêng bản hỏng. Hãy khôi phục từ bản sao lưu.', null, 15000);
  }
  return freshData();
}

const readRec = () => { try { return JSON.parse(localStorage.getItem(BACKUP_KEY)) ?? {}; } catch { return {}; } };
const unsaved = () => { const { changed = 0, at = 0 } = readRec(); return !data.sample && changed > at; };
const writeRec = patch => { try { localStorage.setItem(BACKUP_KEY, JSON.stringify({ ...readRec(), ...patch })); } catch { /* bộ nhớ bị chặn */ } };

/* App có thể mở ở hai nơi (hai tab, tab và app đã cài), mỗi nơi giữ một bản sổ. Nơi kia vừa ghi thì lấy số mới nhất,
   nếu không lần lưu sau ở đây sẽ đè mất. Nút Hoàn tác và bảng đang hỏi dở nói về sổ cũ nên bỏ, số khách trả đang gõ dở
   thì giữ. Trả về true nếu có đổi. */
function refresh() {
  const now = stored();
  if (now === null || now === seen) return false;
  hideToast();
  for (const d of document.querySelectorAll('dialog[open]:not(#room, #google-link)')) d.close();
  const { value, defaultValue } = $('#pay-amount');
  data = load();
  google = readGoogle();
  render();
  if (value !== defaultValue) $('#pay-amount').value = value;
  return true;
}

function save() {
  if (blocked) { notify(NEWER); return false; }
  if (refresh()) {
    if (!blocked) notify('Sổ vừa được sửa ở cửa sổ khác, app đã lấy số mới nhất. Hãy làm lại việc vừa rồi.', null, 10000);
    return false;
  }
  dropUndo();
  // Ghi xuống mà lần sau không đọc lại được là mất cả sổ, nên thà không ghi.
  if (parseData(data).status !== 'ok') {
    data = load();
    render();
    notify('Số vừa nhập không hợp lệ nên app không lưu. Sổ vẫn như trước đó.', null, 10000);
    return false;
  }
  const text = JSON.stringify(data);
  try {
    localStorage.setItem(STORE_KEY, text);
  } catch {
    notify('Máy không cho lưu dữ liệu, những gì vừa nhập sẽ mất khi đóng app. Hãy tải bản sao lưu ngay.', { label: 'Sao lưu', run: backup }, 15000);
    return false;
  }
  seen = text;
  if (!data.sample) writeRec({ first: readRec().first ?? Date.now(), changed: Date.now() });
  syncSoon();
  return true;
}

let data = load();
const ui = { view: 'thu', month: latestMonth(data), room: null, filter: 'all' };

const billSrc = (id = ui.room) => data.months[ui.month].bills[id];
const billsIn = month => roomsIn(data, month).map(r => billOf(data, month, r.id));
const namesOf = bills => bills.map(b => b.room.name).join(', ');
const someRooms = names => (names.length > 8 ? `${names.length} phòng` : `phòng ${names.join(', ')}`);

/* Đổi dữ liệu kèm nút Hoàn tác. change trả về dữ liệu mới, hoặc sửa thẳng data. */
function act(msg, change) {
  const before = structuredClone(data);
  const { month } = ui;
  data = change() ?? data;
  const saved = save();
  render();
  if (saved) notify(msg, { label: 'Hoàn tác', undo: true, run: () => { data = before; ui.month = month; save(); render(); } });
}

/* ===== Hiện trang ===== */
const VIEWS = ['thu', 'ghi', 'cai-dat'];

function render() {
  if (!data.months[ui.month]) ui.month = latestMonth(data);
  const empty = !ui.month;
  $('#sample-bar').hidden = !data.sample;
  renderErasable(empty);
  renderDue();
  $('#empty').hidden = !empty || ui.view === 'cai-dat';
  $('#pager').hidden = empty;
  for (const v of VIEWS) {
    $(`#view-${v}`).hidden = v !== ui.view || (empty && v !== 'cai-dat');
    const tab = $(`.tab[data-view="${v}"]`);
    if (v === ui.view) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
  }
  if (!empty) {
    $('#month').textContent = `Tháng ${monthLabel(ui.month)}`;
    $('#prev-month').disabled = ui.month === monthKeys(data)[0];
    $('#next-month').setAttribute('aria-label', ui.month === latestMonth(data) ? 'Mở tháng mới' : 'Tháng sau');
    if (ui.view === 'thu') renderThu();
    if (ui.view === 'ghi') renderGhi();
  }
  if (ui.view === 'cai-dat') renderSettings();
  if ($('#room').open) {
    if (ui.month && billSrc()) renderRoom(); else $('#room').close();
  }
}

function renderErasable(empty) {
  const place = isTouch() ? 'màn hình chính' : 'Dock';
  $('#erasable').hidden = !erasable || !!data.sample;
  $('#erasable-text').textContent = empty
    ? `Hãy thêm app vào ${place} rồi nhập sổ ở đó. Để trong trình duyệt này thì sổ có thể bị xóa nếu cả tuần không mở.`
    : `Sổ để trong trình duyệt này có thể bị xóa nếu cả tuần không mở. Hãy chuyển sổ sang app trên ${place}.`;
}

$('#install-how').addEventListener('click', () => {
  const on = { touch: isTouch(), mouse: !isTouch(), book: !!ui.month, empty: !ui.month };
  for (const n of document.querySelectorAll('#install [data-on]')) n.hidden = !on[n.dataset.on];
  readyBackup($('#install-backup'), 'Tải bản sao lưu');
  openSheet($('#install'));
});

/* Chỉ vẽ lại khi đổi trang, đổi tháng. Hiện ra giữa lúc đang gõ số thì ô đang gõ bị đẩy xuống. */
function renderDue() {
  const due = dueMonth(data, thisMonth());
  $('#due').hidden = !due || ui.view === 'cai-dat';
  if (!due) return;
  // Trang Ghi số tự cho thấy phòng nào chưa ghi, mà gõ tới đâu thì danh sách ở đây cũ tới đó.
  const last = latestMonth(data), unread = ui.view === 'ghi' ? [] : billsIn(last).filter(b => !isReady(b));
  const who = unread.length > 8 ? `Còn ${unread.length} phòng` : `Phòng ${namesOf(unread)}`;
  $('#due-text').textContent = `Đã sang tháng ${monthLabel(thisMonth())}.${unread.length ? ` ${who} chưa ghi xong số tháng ${monthLabel(last)}.` : ''}`;
  $('#due-go').textContent = `Mở tháng ${monthLabel(due)}`;
}

function go() {
  const v = location.hash.slice(1);
  ui.view = VIEWS.includes(v) ? v : 'thu';
  render();
  window.scrollTo(0, 0);
  screenMoved();
}
window.addEventListener('hashchange', go);
history.scrollRestoration = 'manual'; // tự cuộn về chỗ cũ khi tải lại thì dải báo mới hiện nằm khuất sau đầu trang

/* Chuyển trang từ trong code. Đổi ui.view ngay, vì hashchange chỉ báo sau một nhịp. */
function goTo(view) {
  ui.view = view;
  location.hash = `#${view}`;
}

/* ===== Thu tiền ===== */
const METHOD = { ck: 'chuyển khoản', tm: 'tiền mặt' };
const PAID = { ck: 'Đã chuyển khoản', tm: 'Đã trả tiền mặt' };
const nearMonth = ym => (ym.slice(0, 4) === ui.month.slice(0, 4) ? shortMonth(ym) : monthLabel(ym));

function stateText(b) {
  if (b.status === 'unread') return 'Chưa ghi số';
  if (b.status === 'backwards') return 'Số mới nhỏ hơn số cũ';
  if (b.status === 'vacant') return 'Phòng trống';
  if (b.status === 'over') return `Trả dư ${money(-b.left)}`;
  if (b.status === 'paid') {
    if (b.later) return `${b.moved ? 'Nợ đã chuyển sang' : 'Đã trả đủ ở'} tháng ${nearMonth(b.laterIn)}`;
    const how = new Set(b.payments.map(p => p.method));
    return how.size === 1 ? PAID[[...how][0]] : how.size ? 'Đã trả đủ' : 'Không phải thu';
  }
  if (b.vacant) return 'Đã trả phòng, còn nợ';
  const months = arrears(data, ui.month, b.room.id);
  const text = [
    months > 1 && `nợ ${months} tháng`,
    b.paid + b.later > 0 && `đã trả ${money(b.paid + b.later)}`,
    isStale(b) ? 'cần gửi lại phiếu' : b.sent && !b.paid && `đã gửi phiếu ${dayLabel(b.sent)}`,
    ...doubts(b).map(d => `xem lại số ${d.name.toLowerCase()}`),
  ].filter(Boolean).join(', ') || 'chưa thu';
  return text[0].toUpperCase() + text.slice(1);
}

/* Số nghi ghi nhầm, nhắc cho tới khi gửi phiếu. Gửi rồi là chủ trọ đã xem và thấy đúng. */
const doubts = b => (b.left > 0 && (!b.sent || isStale(b)) ? Object.entries(KIND) : []).flatMap(([kind, k]) => {
  const times = spike(data, b.month, b.room.id, kind);
  return times ? [{ name: k.name, text: `${k.name} dùng ${num(b[k.used])} ${k.unit}, ${oddly(times)}. Xem lại số trước khi gửi.` }] : [];
});
const oddly = times => (times === Infinity ? 'nhiều bất thường' : `gấp ${times} lần mọi khi`);

const owing = b => b.left > 0 && (b.status === 'backwards' || b.vacant || arrears(data, ui.month, b.room.id) > 1);

function doorOf(b) {
  const got = b.moved ? b.paid : b.paid + b.later;
  const f = b.total > 0 ? Math.min(1, got / b.total) : Number(b.status === 'paid' || b.status === 'over');
  const kind = b.status === 'vacant' ? 'is-vacant' : isReady(b) ? '' : 'is-unread';
  const leaf = el('span', { class: 'door-leaf' });
  leaf.style.setProperty('--f', isReady(b) ? f : 0);
  return el('button', {
    class: `door ${kind} ${owing(b) ? 'is-owing' : ''}`, type: 'button', data: { room: b.room.id },
    'aria-label': `Phòng ${b.room.name}: ${stateText(b)}`,
  }, leaf, el('span', { class: 'door-name' }, b.room.name));
}

function rowOf(b) {
  const cell = (n, note) => el('span', { class: 'c' }, n ? money(n) : '', note && el('small', {}, note));
  const extra = b.extras.reduce((n, x) => n + x.amount, 0);
  const note = [b.leaving && 'Khách trả phòng', b.room.note].filter(Boolean).join(', ');
  // Đã trả đủ: điện thoại hiện số đã thu, màn hình rộng đã có cột "Đã thu" nên ghi "Đủ".
  const left = b.left > 0 ? [money(b.left)] : b.status === 'vacant' || b.moved ? []
    : [el('span', { class: 'narrow' }, money(b.paid + b.later)), el('span', { class: 'wide' }, b.left < 0 ? 'Dư' : 'Đủ')];
  return el('li', {}, el('button', {
    class: `row ${owing(b) || isStale(b) || doubts(b).length ? 'is-owing' : ''} ${b.left <= 0 ? 'is-done' : ''}`, type: 'button', data: { room: b.room.id },
  },
  el('span', { class: 'r-name' }, b.room.name),
  el('span', { class: 'r-state' }, stateText(b), note && el('small', {}, note)),
  cell(b.rent),
  cell(b.eAmount, b.kwh != null && `${num(b.kwh)} số`),
  cell(b.wAmount, b.m3 != null && `${num(b.m3)} khối`),
  cell(extra), cell(b.debt), cell(b.paid),
  el('span', { class: 'r-left' }, ...left)));
}

function renderThu() {
  const s = summary(data, ui.month);
  $('#left-label').textContent = s.left ? 'Còn phải thu' : s.later ? 'Đã thu' : 'Đã thu đủ';
  $('#left').textContent = money(s.left || s.paid);
  const how = [s.ck && `chuyển khoản ${money(s.ck)}`, s.tm && `tiền mặt ${money(s.tm)}`].filter(Boolean).join(', ');
  $('#collected').textContent = [
    s.paid ? `Đã thu ${money(s.paid)}${s.ck && s.tm ? `: ${how}` : `, ${how}`}.` : !s.later && 'Chưa thu phòng nào.',
    s.later > 0 && `Phần thiếu ${money(s.later)} đã tính ở tháng sau.`,
  ].filter(Boolean).join(' ');
  $('#unread').hidden = !s.unread;
  $('#unread').replaceChildren(`${s.unread} phòng chưa có tiền điện nước. `, el('a', { href: '#ghi' }, 'Ghi số'));

  const bills = billsIn(ui.month);
  const shown = ui.filter === 'open' ? bills.filter(b => b.left > 0) : bills;
  $('#doors').replaceChildren(...bills.map(doorOf));
  $('#rows').replaceChildren(...shown.map(rowOf));
  $('#rows-none').hidden = shown.length > 0;
  for (const c of document.querySelectorAll('.chip')) c.setAttribute('aria-pressed', c.dataset.filter === ui.filter);
  $('.chip[data-filter="open"]').textContent = `Chưa thu đủ (${s.open})`;
  $('#open-next').hidden = ui.month !== latestMonth(data);
  $('#open-next').textContent = `Mở tháng ${monthLabel(shiftMonth(ui.month, 1))}`;
}

$('#view-thu').addEventListener('click', e => {
  const room = e.target.closest('[data-room]');
  if (room) openRoom(room.dataset.room);
  const chip = e.target.closest('.chip');
  if (chip) { ui.filter = chip.dataset.filter; renderThu(); }
});

/* ===== Đổi tháng, mở tháng mới ===== */
$('#prev-month').addEventListener('click', () => {
  ui.month = monthKeys(data).filter(k => k < ui.month).at(-1);
  render();
});
$('#next-month').addEventListener('click', () => {
  const next = monthKeys(data).find(k => k > ui.month);
  if (next) { ui.month = next; render(); } else askNextMonth();
});
$('#open-next').addEventListener('click', askNextMonth);
$('#due-go').addEventListener('click', askNextMonth);
$('#next-backup').addEventListener('click', async e => { if (await backupHere(e.target)) $('#next-go').focus(); });

function askNextMonth() {
  const month = latestMonth(data), next = shiftMonth(month, 1);
  const bills = billsIn(month), names = keep => namesOf(bills.filter(keep));
  const s = summary(data, month), prices = data.months[month].next;
  const wrong = names(b => b.status === 'backwards'), unread = names(b => b.status === 'unread' && !b.leaving);
  const leaving = names(b => b.leaving), lost = names(b => b.leaving && b.status === 'unread');
  const notes = wrong
    ? [`Phòng ${wrong} có số mới nhỏ hơn số cũ. Sửa ở trang Ghi số trước, nếu không tiền điện nước tháng này sẽ mất.`]
    : [
      `Số cũ của tháng ${monthLabel(next)} lấy từ số mới của tháng ${monthLabel(month)}.`,
      s.left ? `Tiền chưa thu (${money(s.left)}) chuyển thành nợ cũ.` : 'Không phòng nào còn nợ.',
      unread && `Phòng ${unread} chưa ghi số, điện nước sẽ dồn sang tháng sau.`,
      lost && `Phòng ${lost} khách trả phòng mà chưa ghi số lần cuối. Ghi trước khi mở, nếu không sẽ thiếu tiền điện nước.`,
      leaving && `Phòng ${leaving} để trống vì khách trả phòng.`,
      prices && `Dùng giá mới: ${priceText(prices)}.`,
      next > shiftMonth(thisMonth(), 1) && `Bây giờ mới là tháng ${monthLabel(thisMonth())}.`,
    ].filter(Boolean);
  $('#next-title').textContent = `Tháng ${monthLabel(next)}`;
  $('#next-notes').replaceChildren(...notes.map(t => el('li', {}, t)));
  $('#next-backup').hidden = !!wrong || !unsaved();
  readyBackup($('#next-backup'), 'Tải bản sao lưu trước khi mở');
  $('#next-go').textContent = wrong ? 'Tới trang Ghi số' : `Mở tháng ${monthLabel(next)}`;
  $('#next-go').onclick = () => {
    $('#next').close();
    goTo('ghi');
    if (wrong) { ui.month = month; render(); } // có thể đang xem một tháng cũ hơn
    else act(`Đã mở tháng ${monthLabel(next)}.`, () => { ui.month = next; return openNextMonth(data); });
  };
  openSheet($('#next'));
}

/* ===== Ghi số ===== */
const KIND = { e: { name: 'Điện', unit: 'số', used: 'kwh', state: 'eState', old: 'eOld' }, w: { name: 'Nước', unit: 'khối', used: 'm3', state: 'wState', old: 'wOld' } };

/* Dòng dưới ô số. Số cũ đã nằm sẵn ở trên ô. */
function hintOf(b, kind) {
  const k = KIND[kind];
  if (b[k.old] == null) return ['Chưa có số cũ', 'is-bad'];
  if (b[k.state] === 'backwards') return ['Nhỏ hơn số cũ', 'is-bad'];
  if (b[k.state] === 'missing') return ['', ''];
  const used = `Dùng ${num(b[k.used])}`, times = spike(data, ui.month, b.room.id, kind);
  return times ? [`${used}, ${oddly(times)}. Xem lại`, 'is-odd'] : [used, ''];
}

function paintMeters(row, id) {
  const b = billOf(data, ui.month, id);
  for (const box of row.querySelectorAll('.meter')) {
    const [text, cls] = hintOf(b, box.dataset.kind), old = b[KIND[box.dataset.kind].old];
    box.className = `meter ${cls}`;
    box.querySelector('.old').textContent = old == null ? '' : `cũ ${old}`;
    box.querySelector('.hint').textContent = text;
  }
}

/* Phần kể tên phòng còn thiếu nằm ở cuối danh sách: nó dài ngắn theo từng số vừa gõ, để trên đầu thì đẩy mất ô đang gõ. */
function paintProgress() {
  const { meters } = summary(data, ui.month), rest = billsIn(ui.month).filter(b => !isReady(b)), many = rest.length > 8;
  const all = `Đã ghi đủ ${meters} phòng`;
  $('#progress').textContent = !meters ? 'Không có đồng hồ nào' : rest.length ? `Đã ghi ${meters - rest.length} trên ${meters} phòng` : all;
  $('#ghi-end').hidden = !meters;
  $('#ghi-left').textContent = many ? `Còn ${rest.length} phòng chưa ghi xong.` : rest.length ? 'Phòng chưa ghi xong:' : `${all}.`;
  $('#ghi-rooms').replaceChildren(...(many ? [] : rest).map(({ room }) => el('button', {
    class: 'btn', type: 'button', data: { room: room.id }, 'aria-label': `Tới phòng ${room.name}`,
  }, room.name)));
  $('#ghi-done').hidden = rest.length > 0;
}

/* Tới đúng ô còn thiếu hoặc sai của một phòng. Thiếu số cũ thì ô đó nằm trong phần Sửa phòng. */
$('#ghi-rooms').addEventListener('click', e => {
  const id = e.target.closest('button')?.dataset.room;
  if (!id) return;
  const b = billOf(data, ui.month, id), kind = Object.keys(KIND).find(k => ['missing', 'backwards'].includes(b[KIND[k].state]));
  if (b[KIND[kind].old] == null) {
    openRoom(id);
    $('#room-edit').open = true;
    $(`[data-bill="${KIND[kind].old}"]`).focus();
    return;
  }
  const input = $(`#meters [data-room="${id}"] [data-kind="${kind}"] input`);
  input.focus({ preventScroll: true });
  input.select();
  input.scrollIntoView({ block: 'center' });
  screenMoved();
});
$('#ghi-done').addEventListener('click', () => goTo('thu'));

function renderGhi() {
  const rooms = roomsIn(data, ui.month);
  const metered = rooms.filter(r => !billSrc(r.id).vacant && (billSrc(r.id).eOn || billSrc(r.id).wOn));
  $('#meters').replaceChildren(...metered.map(r => {
    const src = billSrc(r.id);
    const box = kind => (src[`${kind}On`] ? el('label', { class: 'meter', data: { kind } },
      el('span', { class: 'm-head' }, el('span', {}, KIND[kind].name), el('span', { class: 'old' })),
      el('input', { value: src[`${kind}New`] ?? '', inputMode: 'numeric', autocomplete: 'off', maxLength: 7, enterKeyHint: 'next', 'aria-label': `${KIND[kind].name} phòng ${r.name}, số mới` }),
      el('span', { class: 'hint' })) : el('span'));
    const row = el('li', { class: 'meter-row', data: { room: r.id } }, el('h3', {}, r.name), box('e'), box('w'));
    paintMeters(row, r.id);
    return row;
  }));
  const vacant = rooms.filter(r => billSrc(r.id).vacant).map(r => r.name);
  const none = rooms.filter(r => !billSrc(r.id).vacant && !billSrc(r.id).eOn && !billSrc(r.id).wOn).map(r => r.name);
  $('#no-meters').textContent = [none.length && `Không có đồng hồ: ${none.join(', ')}.`, vacant.length && `Phòng trống: ${vacant.join(', ')}.`].filter(Boolean).join(' ');
  paintProgress();
}

$('#meters').addEventListener('input', e => {
  const row = e.target.closest('.meter-row'), { kind } = e.target.closest('.meter').dataset;
  const clean = e.target.value.replace(/\D+/g, '');
  if (clean !== e.target.value) e.target.value = clean;
  billSrc(row.dataset.room)[`${kind}New`] = parseCount(clean);
  save();
  paintMeters(row, row.dataset.room);
  paintProgress();
});
$('#meters').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  e.preventDefault(); // không thì phím Enter này bấm luôn nút vừa được chọn ở cuối danh sách
  const all = [...document.querySelectorAll('#meters input')];
  const next = all[all.indexOf(e.target) + 1];
  if (next) { next.focus(); next.select(); return; }
  e.target.blur();
  $('#ghi-end').scrollIntoView({ block: 'nearest' });
  $('#ghi-end button:not([hidden])')?.focus();
});

/* ===== Một phòng ===== */
function openRoom(id) {
  ui.room = id;
  $('#room-edit').open = false;
  renderRoom();
  openSheet($('#room'));
}

$('#room').addEventListener('close', () => {
  document.querySelector(`#rows [data-room="${ui.room}"]`)?.focus({ preventScroll: true });
});

for (const [btn, step] of [['#room-prev', -1], ['#room-next', 1]]) {
  $(btn).addEventListener('click', () => {
    const rooms = roomsIn(data, ui.month);
    const to = rooms[rooms.findIndex(r => r.id === ui.room) + step];
    if (!to) return;
    ui.room = to.id;
    quietUntil = 0; // phòng khác rồi, bấm thu ngay được
    hideToast();
    renderRoom();
    $('#room').scrollTop = 0;
  });
}

const lineOf = r => el('li', {}, el('span', {}, r.name), el('span', {}, money(r.amount)), r.how && el('span', { class: 'how' }, r.how));

function renderRoom() {
  const b = billOf(data, ui.month, ui.room);
  const rooms = roomsIn(data, ui.month);
  const { totalLabel, total } = totalOf(b);
  $('#room-title').textContent = `Phòng ${b.room.name}`;
  $('#room-prev').disabled = rooms[0].id === ui.room;
  $('#room-next').disabled = rooms.at(-1).id === ui.room;
  $('#room-state').textContent = `Tháng ${monthLabel(ui.month)}. ${stateText(b)}.${b.leaving ? ' Khách trả phòng sau tháng này.' : ''}`;
  $('#room-lines').replaceChildren(...linesOf(b).map(lineOf));
  $('#room-total-label').textContent = totalLabel;
  $('#room-total').textContent = money(total);

  const blockedBy = b.eOld == null && b.eState === 'missing' ? 'Chưa có số điện cũ, nhập ở phần Sửa phòng.'
    : b.wOld == null && b.wState === 'missing' ? 'Chưa có số nước cũ, nhập ở phần Sửa phòng.'
      : b.status === 'unread' ? 'Chưa có tiền điện nước. Ghi số xong mới gửi phiếu được.'
        : b.status === 'backwards' ? 'Số mới nhỏ hơn số cũ. Sửa lại số rồi mới gửi phiếu được.' : '';
  const warning = blockedBy || [
    isStale(b) && `Sau khi gửi phiếu ngày ${dayLabel(b.sent)}, tổng tiền đổi từ ${money(b.sentTotal)} thành ${money(b.total)}. Hãy gửi lại phiếu.`,
    ...doubts(b).map(d => d.text),
  ].filter(Boolean).join(' ');
  $('#room-warn').hidden = !warning;
  $('#room-warn').textContent = warning;
  $('#room-send').hidden = !isReady(b) || b.status === 'vacant';
  $('#move-in').hidden = !b.vacant;
  $('#move-in').classList.toggle('btn-main', b.status === 'vacant');
  $('#send').textContent = isTouch() ? 'Gửi ảnh phiếu' : 'Chép ảnh phiếu';

  $('#pay-amount').value = $('#pay-amount').defaultValue = b.left > 0 ? moneyInput(b.left) : '';
  $('#pay-amount').removeAttribute('aria-invalid');
  $('#payments').replaceChildren(...b.payments.map((p, i) => el('li', {},
    `${p.date ? `Ngày ${dayLabel(p.date)}, ` : ''}${METHOD[p.method]} ${money(p.amount)}`,
    el('button', { class: 'link-btn', type: 'button', data: { unpay: i }, 'aria-label': `Xóa khoản ${money(p.amount)}` }, 'Xóa'))));
  renderEdit(b);
}

const editValue = {
  rent: b => moneyInput(billSrc().rent), debt: b => (b.debt < 0 ? `-${moneyInput(-b.debt)}` : b.debt ? moneyInput(b.debt) : ''),
  eOld: b => b.eOld ?? '', wOld: b => b.wOld ?? '', eNew: b => b.eNew ?? '', wNew: b => b.wNew ?? '',
};

function renderEdit(b) {
  const src = billSrc();
  for (const input of document.querySelectorAll('#room-edit input')) {
    const { room, bill, check } = input.dataset;
    if (room) input.value = b.room[room];
    if (bill) input.value = editValue[bill](b);
    if (check) input.checked = src[check];
    input.removeAttribute('aria-invalid');
  }
  renderExtras(src.extras);
  $('#move-out').hidden = src.vacant;
  $('#move-out').textContent = { stay: 'Khách ở tiếp, không trả phòng nữa', skip: `Đánh dấu phòng trống tháng ${shortMonth(ui.month)}`, leave: 'Khách trả phòng' }[moveOutKind(src)];
  $('#remove-room').textContent = `Xóa phòng này từ tháng ${monthLabel(ui.month)}`;
}

const extraRow = i => el('li', { data: { i } },
  el('label', { class: 'f' }, el('span', {}, 'Tên khoản'), el('input', { data: { extra: 'name' }, autocomplete: 'off', maxLength: 40 })),
  el('label', { class: 'f' }, el('span', {}, 'Số tiền'), el('input', { data: { extra: 'amount' }, inputMode: 'decimal', autocomplete: 'off' })),
  el('button', { class: 'nav-btn', type: 'button', data: { unextra: i } }, '×'),
  el('label', {}, el('input', { type: 'checkbox', data: { extra: 'repeat' } }), 'Tháng nào cũng thu'));

/* Giữ lại các ô đang có. Mỗi lần rời ô là vẽ lại, mà tạo ô mới thì ô vừa chạm vào biến mất, số gõ tiếp rơi ra ngoài. */
function renderExtras(extras) {
  const list = $('#extras');
  while (list.children.length > extras.length) list.lastElementChild.remove();
  while (list.children.length < extras.length) list.append(extraRow(list.children.length));
  extras.forEach((x, i) => {
    const [name, amount, repeat] = list.children[i].querySelectorAll('input');
    name.value = x.name;
    amount.value = x.amount ? moneyInput(x.amount) : '';
    amount.removeAttribute('aria-invalid');
    repeat.checked = !!x.repeat;
    list.children[i].querySelector('button').setAttribute('aria-label', `Xóa khoản ${x.name}`);
  });
}

/* Vẽ lại mà chỗ đang bấm đứng yên: phía trên thêm bớt một dòng tiền thì cuộn bù, kẻo ngón tay trúng nút khác. */
function steady(node, paint) {
  const { top } = node.getBoundingClientRect();
  paint();
  $('#room').scrollTop += node.getBoundingClientRect().top - top;
}

/* Lưu khi rời ô. Trả về false nếu không hiểu giá trị vừa gõ. */
function editRoom(input) {
  const { room, bill, kind, check, extra } = input.dataset;
  const src = billSrc();
  const text = input.value.trim();
  if (check) { src[check] = input.checked; return true; }
  if (extra) {
    const x = src.extras[input.closest('li').dataset.i];
    if (extra === 'repeat') { x.repeat = input.checked; return true; }
    if (extra === 'name') { x.name = text; return true; }
    const n = text ? parseMoney(text) : 0;
    if (n != null) x.amount = n;
    return n != null;
  }
  if (room) {
    const taken = room === 'name' && roomsIn(data, ui.month).some(r => r.id !== ui.room && r.name === text);
    if (room === 'name' && (!text || taken)) return false;
    data.rooms.find(r => r.id === ui.room)[room] = text;
    return true;
  }
  if (kind === 'count') { src[bill] = parseCount(text); return true; }
  // Số cũ, nợ cũ: để trống là quay lại số tự lấy từ tháng trước, và có thể âm.
  if (!text && kind !== 'money') { delete src[bill]; return true; }
  const n = kind === 'auto' ? parseCount(text) : parseMoney(text.replace(/^-/, ''));
  if (n == null) return false;
  src[bill] = n && kind !== 'money' && text.startsWith('-') ? -n : n;
  return true;
}

$('#room-edit').addEventListener('change', e => {
  if (!editRoom(e.target)) {
    e.target.setAttribute('aria-invalid', 'true');
    notify(e.target.dataset.room ? 'Tên phòng trống hoặc trùng với phòng khác.' : 'Không hiểu số vừa nhập. Ví dụ đúng: 900.000');
    return;
  }
  if (e.target.hasAttribute('aria-invalid')) hideToast(); // vừa sửa xong ô sai
  save();
  steady($('#room-edit'), render);
});

$('#add-extra').addEventListener('click', () => {
  billSrc().extras.push({ name: '', amount: 0, repeat: true });
  save();
  steady($('#room-edit'), render);
  $('#extras li:last-child input')?.focus();
});

$('#remove-room').addEventListener('click', () => {
  const id = ui.room, { name } = data.rooms.find(r => r.id === id);
  $('#room').close();
  act(`Đã xóa phòng ${name} từ tháng ${monthLabel(ui.month)}.`, () => removeRoom(data, ui.month, id));
});

/* Chạm vào ô tiền là chọn hết, để gõ số mới thay luôn số đang có. Phải chọn lại sau cú chạm, vì trình duyệt vừa
   đặt con trỏ vào chỗ đó (Safari đặt sau cả sự kiện click). */
const MONEY_INPUTS = '#pay-amount, [data-bill="rent"], [data-bill="debt"], [data-extra="amount"]';
let picked = null;
$('#room').addEventListener('focusin', e => {
  picked = e.target.matches(MONEY_INPUTS) ? e.target : null;
  picked?.select();
});
$('#room').addEventListener('click', e => {
  const input = picked, was = input?.value;
  picked = null;
  if (e.target === input) setTimeout(() => { if (input.value === was) input.select(); }); // máy chậm thì có khi đã gõ rồi
});

/* Vừa ghi hay xóa một khoản thì các nút trôi chỗ, cú thứ hai của lần bấm đúp dễ ghi thêm khoản nữa hoặc trúng nút Xóa.
   Đừng cuộn bù ở đây: màn hình thấp thì nút sang phòng kế ở đầu bảng bị đẩy khuất. */
let quietUntil = 0;
$('#room').addEventListener('click', e => {
  const { pay, unpay, unextra } = e.target.closest('button')?.dataset ?? {};
  if (!(pay || unpay || unextra) || performance.now() < quietUntil) return;
  const { left, moved, laterIn, room: { name } } = billOf(data, ui.month, ui.room);
  let run = null;
  if (pay) {
    const input = $('#pay-amount'), typed = input.value.trim();
    // Gõ đúng con số đang thiếu thì là số đó, kể cả khoản lẻ dưới 10.000đ.
    const amount = parseMoney(`${typed}đ`) === left ? left : parseMoney(typed);
    if (!amount) {
      const done = left <= 0 && !typed;
      if (!done) input.setAttribute('aria-invalid', 'true');
      input.focus();
      notify(!done ? 'Nhập số tiền khách trả, ví dụ 900.000'
        : moved ? `Nợ của phòng ${name} đã chuyển sang tháng ${nearMonth(laterIn)}, ghi thu ở tháng đó.`
          : `Phòng ${name} không còn thiếu tiền. Khách đưa thêm thì nhập số tiền.`);
      return;
    }
    run = () => act(`Phòng ${name} trả ${money(amount)} ${METHOD[pay]}.`, () => { billSrc().payments.push({ amount, method: pay, date: today() }); });
  }
  if (unpay) run = () => act(`Đã xóa một khoản thu của phòng ${name}.`, () => { billSrc().payments.splice(Number(unpay), 1); });
  if (unextra) run = () => act('Đã xóa khoản này.', () => { billSrc().extras.splice(Number(unextra), 1); });
  if (unextra) steady($('#room-edit'), run); else run();
  quietUntil = performance.now() + 700;
});

/* ===== Khách ra, khách vào ===== */
/* Tháng cũ chỉ sửa được riêng tháng đó, vì tháng sau có thể đã là khách khác. Báo trả phòng rồi đổi ý thì tháng nào cũng
   sửa được, miễn là tháng sau còn trống. */
function moveOutKind(src) {
  const next = monthKeys(data).find(k => k > ui.month);
  if (src.leaving && (!next || data.months[next].bills[ui.room]?.vacant)) return 'stay';
  return next ? 'skip' : 'leave';
}

$('#move-out').addEventListener('click', () => {
  const id = ui.room, b = billOf(data, ui.month, id), { name } = b.room, kind = moveOutKind(billSrc(id));
  const month = monthLabel(ui.month), next = monthLabel(shiftMonth(ui.month, 1));
  const canSkip = b.paid <= Math.max(0, b.debt); // bỏ tiền tháng này mà khách đã trả thì tiền đó thành trả dư
  if (kind === 'stay') { act(`Phòng ${name} khách ở tiếp.`, () => stay(data, ui.month, id)); return; }
  if (kind === 'skip') {
    if (canSkip) act(`Phòng ${name} trống tháng ${month}, không tính tiền tháng này.`, () => { billSrc(id).vacant = true; });
    else notify(`Phòng ${name} đã thu tiền tháng ${month}. Nếu phòng trống cả tháng thì xóa khoản thu đó trước.`);
    return;
  }
  ask(`Khách trả phòng ${name}`, [
    b.status === 'unread' ? 'Chưa ghi số điện nước lần cuối. Ghi rồi thì phiếu tháng này mới đủ tiền.'
      : (b.eState !== 'off' || b.wState !== 'off') && 'Khách còn dùng điện nước sau lần ghi số thì sửa lại số mới, để tính tới ngày khách đi.',
    b.left > 0 && `Khách còn phải trả ${money(b.left)}. App giữ khoản này ở phòng tới khi có khách mới.`,
    b.left < 0 && `Khách đang trả dư ${money(-b.left)}, nhớ trả lại cho khách.`,
    !canSkip && `Khách đã trả tiền trong tháng ${month} nên tháng này vẫn tính.`,
  ], [
    [`Tính hết tháng ${shortMonth(ui.month)}, trống từ tháng ${shortMonth(shiftMonth(ui.month, 1))}`, () => act(`Phòng ${name} trống từ tháng ${next}.`, () => { billSrc(id).leaving = true; })],
    canSkip && [`Trống luôn, không tính tiền tháng ${shortMonth(ui.month)}`, () => act(`Phòng ${name} trống từ tháng ${month}.`, () => { billSrc(id).vacant = true; })],
  ]);
});

$('#move-in').addEventListener('click', () => {
  const id = ui.room, b = billOf(data, ui.month, id), src = billSrc(id), { name } = b.room, month = monthLabel(ui.month);
  const past = monthBefore(data, ui.month, id), later = vacantAfter(data, ui.month, id);
  const start = [[src.eOn, 'điện', b.eNew ?? b.eOld], [src.wOn, 'nước', b.wNew ?? b.wOld]].filter(([on, , n]) => on && n != null).map(([, what, n]) => `${what} ${n}`).join(', ');
  // Làm thử để biết phần nào của khách trước, phần nào của khách mới: khách trước có khi trả nợ ở tháng sau nữa.
  const done = moveIn(data, ui.month, id), settled = done.months[ui.month].bills[id].debt ?? 0;
  const owed = past ? billOf(done, past, id).left : Math.max(0, b.debt) - settled;
  const ahead = [ui.month, ...later].flatMap(k => done.months[k].bills[id].payments).reduce((n, p) => n + p.amount, 0) - settled;
  const wasHere = !past || !data.months[past].bills[id].vacant; // vừa mới trống thì có thể là đánh dấu nhầm
  ask(`Khách mới phòng ${name}`, [
    src.rent ? `Tiền phòng ${money(src.rent)} một tháng, tính từ tháng ${month}.` : `Tính tiền từ tháng ${month}. Nhớ nhập tiền phòng.`,
    start && `Số cũ là ${start}. Đồng hồ lúc khách vào khác số này thì sửa Điện cũ, Nước cũ.`,
    later.length && `Tháng ${later.map(monthLabel).join(', ')} đang trống cũng thành có khách.`,
    owed > 0 && `Khách trước còn thiếu ${money(owed)}. Khoản này không tính cho khách mới${past ? `, xem lại ở tháng ${monthLabel(past)}` : ''}.`,
    owed < 0 && `Khách trước trả dư ${money(-owed)}, không chuyển sang khách mới.`,
    ahead > 0 && `${money(ahead)} đã thu khi phòng trống tính là của khách mới.`,
    wasHere && 'Khách cũ vẫn ở thì nợ cũ và số đã ghi giữ nguyên.',
  ], [
    [`Nhận khách từ tháng ${month}`, () => {
      act(`Phòng ${name} có khách mới từ tháng ${month}.`, () => moveIn(data, ui.month, id));
      $('#room-edit').open = true;
    }],
    wasHere && ['Không phải khách mới, khách cũ vẫn ở', () => act(`Phòng ${name} khách cũ vẫn ở.`, () => stay(data, ui.month, id))],
  ]);
});

/* ===== Gửi phiếu ===== */
/* Nhớ cả tổng tiền lúc gửi, để sau đó tiền đổi thì nhắc gửi lại (isStale). */
function markSent(msg, { month, room, total }) {
  const src = data.months[month]?.bills[room.id];
  if (!src) return;
  Object.assign(src, { sent: today(), sentTotal: total });
  const saved = save();
  render();
  if (saved) notify(msg);
}

function showImage(slip, url, note) {
  $('#shot-title').textContent = slip.title;
  $('#shot-note').textContent = note;
  $('#shot-img').src = url;
  $('#shot-img').alt = slipText(slip);
  openSheet($('#shot'));
}
const HOLD = 'Bấm giữ vào ảnh (máy tính: chuột phải) để lưu hoặc sao chép.';

$('#send').addEventListener('click', async () => {
  const slip = slipOf(data, ui.month, ui.room), bill = billOf(data, ui.month, ui.room);
  const { url, blob } = slipImage(slip);
  const file = new File([blob], `${ascii(slip.title).replaceAll(' ', '-')}-T${slip.month.replace('/', '-')}.png`, { type: 'image/png' });
  if (isTouch() && canShare(file)) {
    const result = await shareFile(file);
    if (result === 'shared') markSent(`Đã gửi phiếu ${slip.title.toLowerCase()}.`, bill);
    if (result !== 'failed') return;
  } else if (window.ClipboardItem && await copy(() => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]))) {
    markSent(`Đã chép ảnh phiếu ${slip.title.toLowerCase()}, dán vào khung chat để gửi.`, bill);
    return;
  }
  showImage(slip, url, `Máy này không gửi ảnh trực tiếp được. ${HOLD}`);
});

$('#copy-text').addEventListener('click', async () => {
  const slip = slipOf(data, ui.month, ui.room), bill = billOf(data, ui.month, ui.room);
  if (await copy(() => navigator.clipboard.writeText(slipText(slip)))) markSent(`Đã chép phiếu ${slip.title.toLowerCase()}, dán vào khung chat để gửi.`, bill);
  else notify('Trình duyệt không cho chép. Dùng nút Xem ảnh.');
});

$('#see-image').addEventListener('click', () => {
  const slip = slipOf(data, ui.month, ui.room);
  showImage(slip, slipImage(slip).url, HOLD);
});

/* ===== Cài đặt ===== */
$('#bank-bin').append(el('option', { value: '' }, 'Chọn ngân hàng'), ...BANKS.map(([bin, name]) => el('option', { value: bin }, name)));

function renderSettings() {
  const m = data.months[ui.month];
  $('#set-prices').hidden = !m;
  if (m) {
    const latest = latestMonth(data), next = ui.month === latest ? m.next : null;
    $('#prices-title').textContent = `Giá điện nước tháng ${monthLabel(ui.month)}`;
    for (const i of document.querySelectorAll('[data-price]')) i.value = num(m[i.dataset.price]);
    $('#prices-note').textContent = next ? `Từ tháng ${monthLabel(shiftMonth(ui.month, 1))}: ${priceText(next)}.`
      : ui.month === latest ? 'Tháng mở sau dùng theo giá này. Tháng cũ giữ giá cũ.'
        : `Giá này chỉ của tháng ${monthLabel(ui.month)}. Tháng mở sau dùng theo giá tháng ${monthLabel(latest)}.`;
    $('#prices-keep').hidden = !next;
  }
  for (const i of document.querySelectorAll('[data-bank]')) i.value = data.bank[i.dataset.bank];
  $('#place').value = data.name;
  const { bin, account } = data.bank;
  $('#qr-test').hidden = !(bin && account);
  if (bin && account) {
    const canvas = $('#qr');
    canvas.width = canvas.height = 432;
    drawQr(canvas.getContext('2d'), vietqr({ bin, account }), 0, 0, 432, 1);
  }
  $('#export-xlsx').disabled = !m;
  const { at } = readRec();
  $('#backup-when').textContent = at ? `Sao lưu gần nhất: ${new Date(at).toLocaleDateString('vi-VN')}.` : 'Chưa sao lưu lần nào.';
  renderGoogle();
  $('#set-drop').hidden = monthKeys(data).length < 2;
  if (m) $('#drop-month').textContent = `Xóa tháng ${monthLabel(latestMonth(data))}`;
}

const PRICE = { electric: { name: 'Điện', unit: 'số', used: 'kwh' }, water: { name: 'Nước', unit: 'khối', used: 'm3' } };
const priceText = p => Object.keys(PRICE).filter(k => p[k] != null).map(k => `${PRICE[k].name.toLowerCase()} ${money(p[k])} một ${PRICE[k].unit}`).join(', ');

/* Đổi giá khi tháng đang xem đã có tiền điện nước thì hỏi áp dụng từ tháng nào: tính lại là đổi cả tiền của phòng đã thu. */
function changePrice(kind, text) {
  const price = parsePrice(text), old = data.months[ui.month][kind], { name, unit, used } = PRICE[kind];
  renderSettings(); // trả ô về giá đang dùng, chọn xong mới đổi
  if (price == null && text.trim()) notify('Không hiểu giá vừa nhập. Ví dụ đúng: 3.500');
  if (price == null || price === old) return;

  const label = `${name} ${money(price)} một ${unit}`, month = monthLabel(ui.month), next = monthLabel(shiftMonth(ui.month, 1));
  const now = () => act(`${label} từ tháng ${month}.`, () => {
    const m = data.months[ui.month];
    m[kind] = price;
    if (m.next) delete m.next[kind];
    if (m.next && !Object.keys(m.next).length) delete m.next;
  });
  const later = () => act(`${label} từ tháng ${next}.`, () => {
    const m = data.months[ui.month];
    m.next = { ...m.next, [kind]: price };
  });
  const bills = billsIn(ui.month).filter(b => b[used]), paid = bills.filter(b => b.left <= 0).length;
  if (!bills.length) { now(); return; }
  const latest = ui.month === latestMonth(data);
  ask(`Giá ${name.toLowerCase()} ${money(price)}`, [
    `Tháng ${month} đang tính ${money(old)} một ${unit}.`,
    paid && `Tính lại tháng này thì ${paid} phòng đã trả đủ sẽ thành ${price > old ? 'thiếu tiền' : 'trả dư'}.`,
    !latest && 'Các tháng sau đã có giá riêng nên không đổi theo.',
  ], [latest && [`Áp dụng từ tháng ${next}`, later], [`Tính lại tháng ${month}`, now]]);
}

$('#prices-keep').addEventListener('click', () => act('Đã bỏ giá mới.', () => { delete data.months[ui.month].next; }));

$('#view-cai-dat').addEventListener('change', e => {
  const { price, bank } = e.target.dataset;
  if (price) { changePrice(price, e.target.value); return; }
  if (bank === 'account') data.bank.account = e.target.value.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  else if (bank === 'holder') data.bank.holder = ascii(e.target.value).toUpperCase();
  else if (bank) data.bank[bank] = e.target.value;
  else if (e.target.id === 'place') data.name = e.target.value.trim();
  else return;
  save();
  renderSettings();
});

$('#add-form').addEventListener('submit', e => {
  e.preventDefault();
  const names = roomNames($('#add-names').value), rent = parseMoney($('#add-rent').value);
  if (!names.length || rent == null) {
    // Bấm đúp thì tới cú sau ô tên đã trống: đừng che câu "Đã thêm" và nút Hoàn tác.
    if (names.length || !toastShown()) notify(names.length ? 'Nhập tiền phòng, ví dụ 900.000' : 'Nhập tên phòng, ví dụ 1-10');
    $(names.length ? '#add-rent' : '#add-names').focus();
    return;
  }
  const month = ui.month ?? thisMonth();
  const before = roomsIn(data, month).length;
  const next = addRooms(data, month, names, rent);
  const added = roomsIn(next, month).length - before;
  if (!added) { notify('Các phòng này đã có rồi.'); return; }
  act(`Đã thêm ${added} phòng.`, () => next);
  $('#add-names').value = '';
  $('#add-names').focus();
});

$('#drop-month').addEventListener('click', () => {
  const month = latestMonth(data), label = monthLabel(month), bills = billsIn(month);
  const read = bills.filter(b => b.eNew != null || b.wNew != null).length, taken = bills.flatMap(b => b.payments).length;
  const { added, changed, prices } = editsIn(data);
  const edits = [changed.length && someRooms(changed), prices && 'giá điện nước'].filter(Boolean).join(', ');
  ask(`Xóa tháng ${shortMonth(month)}?`, [
    read && `Mất số điện nước đã ghi của ${read} phòng.`,
    taken && `Mất ${taken} khoản thu, tổng ${money(summary(data, month).paid)}.`,
    added.length && `Mất ${someRooms(added)}, vì chỉ có trong tháng này.`,
    edits && `Mất những gì đã sửa trong tháng này: ${edits}.`,
    !read && !taken && !added.length && !edits && 'Tháng này chưa ghi số và chưa thu tiền.',
    'Các tháng trước giữ nguyên.',
  ], [[`Xóa tháng ${label}`, () => act(`Đã xóa tháng ${label}.`, () => dropLatestMonth(data))]]);
});

/* ===== Dữ liệu mẫu ===== */
$('#sample-start').addEventListener('click', () => { data = sampleData(thisMonth()); ui.month = latestMonth(data); save(); render(); screenMoved(); });
$('#sample-end').addEventListener('click', () => { data = freshData(); ui.month = null; save(); goTo('thu'); render(); screenMoved(); });

/* ===== Excel ===== */
let book = []; // các trang tính của tệp đang nhập
let table = null;

for (const b of document.querySelectorAll('[data-do="import"]')) b.addEventListener('click', () => $('#file-table').click());

$('#file-table').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    book = /\.csv$/i.test(file.name)
      ? [{ name: file.name.replace(/\.csv$/i, ''), rows: parseCsv(await file.text()) }]
      : await readXlsx(await file.arrayBuffer());
  } catch (err) {
    notify(`Không đọc được tệp. ${err.message?.startsWith('Tệp') ? err.message : 'Hãy tải bảng tính về dạng Excel (.xlsx) rồi thử lại.'}`, null, 8000);
    return;
  }
  $('#import-sheet').replaceChildren(...book.map((s, i) => el('option', { value: i }, s.name)));
  $('#import-sheet').value = book.length - 1;
  const last = shiftMonth(thisMonth(), 1);
  $('#import-only').checked = false;
  $('#import-month').replaceChildren(...Array.from({ length: 25 }, (_, i) => shiftMonth(last, -i)).map(k => el('option', { value: k }, monthLabel(k))));
  previewImport(true);
  openSheet($('#import'));
});

/* Sổ sau khi nhập bảng đang xem trước. Đang có sổ thì chỉ thêm hoặc thay đúng một tháng, trừ khi chọn bỏ sổ đang có. */
function imported(month) {
  if (data.rooms.length && !data.sample && !$('#import-only').checked) return mergeTable(data, table, month);
  return { ...tableToData(table, month), ...(data.sample ? {} : { name: data.name, bank: data.bank }) };
}

function previewImport(guess) {
  const sheet = book[$('#import-sheet').value];
  if (guess) $('#import-month').value = guessMonth(sheet.name);
  if (!$('#import-month').value) $('#import-month').value = thisMonth();
  const month = $('#import-month').value, label = monthLabel(month);
  const mine = data.sample ? [] : monthKeys(data), others = mine.filter(k => k !== month), had = mine.includes(month);
  $('#import-other').hidden = !others.length;
  if (!others.length) $('#import-only').checked = false;
  const only = $('#import-only').checked;
  let result = '', notes = [];
  try {
    table = readTable(sheet.rows, earlierTables(book, month));
    const next = imported(month), s = summary(next, month);
    if (parseData(next).status !== 'ok') throw new Error('Trang tính này có số app không hiểu được nên chưa nhập được.');
    result = `${s.rooms} phòng, điện ${money(table.electric)} một số, nước ${money(table.water)} một khối. Đã thu ${money(s.paid)}, còn phải thu ${money(s.left)}.`;
    const taken = had ? billsIn(month).flatMap(b => b.payments).length : 0;
    const off = mismatches(next, month), before = had ? month : mine.filter(k => k < month).at(-1);
    const gone = only ? [] : roomsIn(data, before).filter(r => !next.months[month].bills[r.id]).map(r => r.name);
    notes = [
      only ? `Sổ đang có (${contentOf(data)}) sẽ mất, chỉ còn bảng này.`
        : had ? `Tháng ${label} trong app sẽ được thay bằng bảng này${taken ? `, mất ${taken} khoản thu đã ghi` : ''}.${others.length ? ' Các tháng khác vẫn còn.' : ''}`
          : others.length && `Thêm tháng ${label} vào sổ, các tháng đang có giữ nguyên.`,
      !only && had && others.some(k => k > month) && 'Tháng sau tính lại số cũ, nợ cũ theo bảng này.',
      gone.length && `Bảng không có ${someRooms(gone)} ${had ? `nên tháng ${label} sẽ không còn ${gone.length > 1 ? 'các phòng' : 'phòng'} này` : 'mà tháng trước trong sổ có'}.`,
      off.debt.length && `Nợ cũ trong bảng khác với số còn thiếu của tháng trước trong sổ: ${someRooms(off.debt)}. App dùng số trong bảng.`,
      off.old.length && `Số cũ trong bảng khác với số mới của tháng trước trong sổ: ${someRooms(off.old)}. App dùng số trong bảng.`,
      ...table.warnings,
    ].filter(Boolean);
  } catch (err) {
    table = null;
    result = err.message;
  }
  $('#import-result').textContent = result;
  $('#import-notes').replaceChildren(...notes.map(t => el('li', {}, t)));
  $('#import-go').hidden = !table;
  $('#import-go').textContent = only ? 'Thay cả sổ bằng bảng này' : had ? `Thay tháng ${label}` : others.length ? `Thêm tháng ${label}` : 'Dùng bảng này';
}
$('#import-sheet').addEventListener('change', () => previewImport(true));
for (const id of ['#import-month', '#import-only']) $(id).addEventListener('change', () => previewImport(false));

$('#import-go').addEventListener('click', () => {
  const month = $('#import-month').value, next = imported(month);
  $('#import').close();
  goTo('thu');
  act(`Đã nhập ${table.rooms.length} phòng vào tháng ${monthLabel(month)}.`, () => { ui.month = month; return next; });
});

$('#export-xlsx').addEventListener('click', async () => {
  const sheets = monthKeys(data).reverse().map(k => ({ name: `Tháng ${shortMonth(k)}-${k.slice(0, 4)}`, rows: monthTable(data, k), money: MONEY_COLUMNS }));
  const file = new File([writeXlsx(sheets)], `Tien-tro-${ui.month}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  notify(await saveFile(file) ? 'Đã xuất tệp Excel.' : 'Đã hủy, chưa xuất.');
});

/* ===== Google Trang tính ===== một chiều: app chép sổ lên, không đọc về (xem google.js). */
let google = readGoogle();
let syncTimer = 0, syncing = null, fails = 0;

function readGoogle() {
  try {
    const rec = JSON.parse(localStorage.getItem(GOOGLE_KEY));
    return scriptUrl(rec.url).url ? rec : null;
  } catch { return null; }
}

function setGoogle(rec) {
  google = rec;
  try {
    if (rec) localStorage.setItem(GOOGLE_KEY, JSON.stringify(rec)); else localStorage.removeItem(GOOGLE_KEY);
  } catch { /* bộ nhớ bị chặn thì chỉ nhớ tới khi đóng app */ }
}

const canSync = () => google && !blocked && !data.sample;

/* Chờ gõ xong mới gửi, để ghi số cả dãy chỉ gửi vài lần. */
function syncSoon(ms = 4000) {
  clearTimeout(syncTimer);
  if (canSync()) syncTimer = setTimeout(sync, ms);
}

/* all: gửi lại mọi tháng, kể cả tháng không đổi. */
async function sync(all = false) {
  clearTimeout(syncTimer);
  if (syncing) { await syncing; return sync(all); }
  refresh(); // cửa sổ này có thể đang giữ sổ cũ, đừng chép đè lên số mới trên Google
  if (!canSync() || (!all && !pending(data, google).length)) return;
  syncing = push(google, data, { all });
  renderGoogle();
  const rec = await syncing;
  syncing = null;
  if (google?.url === rec.url) setGoogle(rec); // có thể vừa ngừng nối trong lúc gửi
  renderGoogle();
  fails = rec.error ? fails + 1 : 0;
  if (!fails || !navigator.onLine) return; // có mạng lại thì sự kiện online sẽ gửi
  syncSoon(5000 * 2 ** Math.min(fails - 1, 7)); // 5 giây, 10 giây… rồi 10 phút một lần
  // Hỏng lần thứ hai mới báo, và chỉ báo một lần. Không báo thì chủ trọ tưởng trên Google là số mới nhất.
  if (fails === 2 && ui.view !== 'cai-dat') {
    notify('Chưa chép được số mới lên Google Trang tính.', { label: 'Xem', run: () => goTo('cai-dat') });
  }
}

const timeOf = ms => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

function renderGoogle() {
  $('#google-setup').hidden = !!google;
  $('#google-now').hidden = $('#google-off').hidden = $('#google-state').hidden = !google;
  $('#google-now').disabled = !!syncing || !canSync();
  if (!google) return;
  const last = google.at ? ` Lần chép gần nhất: ${timeOf(google.at)}.` : '';
  $('#google-state').textContent = data.sample ? 'Đang xem dữ liệu mẫu nên app không chép gì lên Google.'
    : syncing ? 'Đang chép lên Google…'
    : google.error ? `${google.error}${last}`
    : pending(data, google).length ? `Có thay đổi chưa chép lên Google.${last}`
    : `Trên Google đang là số mới nhất.${last}`;
  $('#google-state').classList.toggle('warn', !!google.error && !syncing && !data.sample);
}

$('#google-code').textContent = SCRIPT;
$('#google-setup').addEventListener('click', () => {
  $('#google-error').hidden = true;
  $('#google-copy').textContent = 'Chép mã';
  openSheet($('#google-link'));
});

$('#google-copy').addEventListener('click', async e => {
  const done = await copy(() => navigator.clipboard.writeText(SCRIPT));
  e.target.textContent = done ? 'Đã chép mã' : 'Không chép được, hãy tự chép ở dưới';
  if (!done) $('#google-code').closest('details').open = true;
});

$('#google-go').addEventListener('click', async e => {
  const button = e.target, { url, error } = scriptUrl($('#google-url').value);
  const fail = msg => { $('#google-error').textContent = msg; $('#google-error').hidden = false; };
  if (error) { fail(error); $('#google-url').focus(); return; }
  $('#google-error').hidden = true;
  button.disabled = true;
  button.textContent = 'Đang chép lên Google…';
  // Dữ liệu mẫu thì chỉ thử link, không gửi số mẫu lên bảng tính thật.
  const rec = await push({ url }, data.sample ? { ...data, months: {} } : data, { all: true });
  button.disabled = false;
  button.textContent = 'Nối và chép sổ lên';
  if (rec.error) { fail(rec.error); return; }
  setGoogle(rec);
  $('#google-url').value = '';
  $('#google-link').close();
  renderGoogle();
  const count = Object.keys(rec.sent).length;
  notify(count ? `Đã nối và chép ${count} tháng lên Google Trang tính.` : 'Đã nối với Google Trang tính.');
});

$('#google-now').addEventListener('click', () => sync(true));

$('#google-off').addEventListener('click', () => {
  const before = google;
  setGoogle(null);
  renderGoogle();
  notify('Đã ngừng nối. Các trang đã chép vẫn còn trên Google.', { label: 'Nối lại', run: () => { setGoogle(before); renderGoogle(); syncSoon(); } });
});

window.addEventListener('online', () => syncSoon(1000));
// Rời app thì gửi ngay, vì điện thoại có thể tắt hẳn app trước khi hết giờ chờ. Quay lại thì gửi nốt phần còn thiếu.
document.addEventListener('visibilitychange', () => { if (document.hidden) sync(); else syncSoon(1000); });

/* ===== Mở ở nhiều cửa sổ, hoặc mở lại từ trạng thái treo ===== */
window.addEventListener('storage', e => {
  if (e.key === STORE_KEY) refresh();
  if (e.key === GOOGLE_KEY) { google = readGoogle(); renderGoogle(); }
});
// App treo từ tháng trước: có thể nơi khác đã ghi sổ, và có thể đã sang tháng mới.
const wake = () => { google = readGoogle(); if (!refresh()) renderDue(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
window.addEventListener('pageshow', e => { if (e.persisted) wake(); });

/* ===== Sao lưu ===== */
async function saveBackup() {
  const text = blocked ? localStorage.getItem(STORE_KEY) : JSON.stringify(data, null, 1);
  const saved = await saveFile(new File([text], `keyring-${today()}.json`, { type: 'application/json' }));
  if (saved) writeRec({ at: Date.now() });
  if (ui.view === 'cai-dat') renderSettings();
  return saved;
}

/* Nút sao lưu nằm trong một bảng: báo kết quả ngay trên nút, vì thông báo nổi sẽ che mất việc kế tiếp. */
function readyBackup(button, label) {
  button.disabled = false;
  button.textContent = label;
}
async function backupHere(button) {
  const saved = await saveBackup();
  if (saved) Object.assign(button, { disabled: true, textContent: 'Đã tạo bản sao lưu' });
  return saved;
}
$('#install-backup').addEventListener('click', e => backupHere(e.target));

async function backup() {
  const saved = await saveBackup();
  notify(saved ? 'Đã tạo bản sao lưu. Nên gửi thêm một bản cho chính mình qua Zalo hoặc email.' : 'Đã hủy, chưa sao lưu.', null, 7000);
}
$('#backup').addEventListener('click', backup);
for (const b of document.querySelectorAll('[data-do="restore"]')) b.addEventListener('click', () => $('#file-backup').click());

$('#file-backup').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let parsed = { status: 'invalid' };
  try { parsed = parseData(JSON.parse(await file.text())); } catch { /* báo bên dưới */ }
  if (parsed.status === 'newer') { notify(NEWER, null, 8000); return; }
  if (parsed.status !== 'ok') { notify('Không đọc được tệp này. Hãy chọn tệp .json tạo bằng nút “Tải bản sao lưu”.', null, 8000); return; }
  if (data.sample || !data.rooms.length) { restore(parsed.data); return; }
  const lost = monthKeys(data).filter(k => !parsed.data.months[k]).map(monthLabel).join(', ');
  ask('Khôi phục sổ', [
    `Trong tệp: ${contentOf(parsed.data)}.`,
    `Trên máy: ${contentOf(data)}. Sổ này sẽ được thay bằng sổ trong tệp.`,
    lost && `Trong tệp không có tháng ${lost}, nên sẽ mất tháng ${lost}.`,
  ], [['Thay bằng sổ trong tệp', () => restore(parsed.data)]]);
});

function contentOf(d) {
  const keys = monthKeys(d);
  if (!keys.length) return 'chưa có phòng nào';
  const [first, last] = [keys[0], keys.at(-1)].map(monthLabel);
  return `${roomsIn(d, keys.at(-1)).length} phòng, tháng ${first === last ? first : `${first} đến ${last}`}`;
}

const restore = next => act(`Đã khôi phục ${contentOf(next)}.`, () => { ui.month = latestMonth(next); return next; });

function remindBackup() {
  if (blocked || data.sample || toastShown()) return;
  const due = backupReminder(readRec(), Date.now());
  if (!due) return;
  writeRec({ asked: Date.now() });
  notify(due === 'never' ? 'Sổ này chưa được sao lưu lần nào.' : 'Đã hơn hai tuần chưa sao lưu sổ.', { label: 'Sao lưu', run: backup }, 10000);
}

/* ===== Chạy không cần mạng (xem sw.js) ===== */
function startOffline() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data === 'updated') notify('Đã có bản mới của app.', { label: 'Tải lại', run: () => location.reload() }, 15000);
  });
  navigator.serviceWorker.register('sw.js').catch(() => { /* vẫn chạy như trang web thường */ });

  // App ở màn hình chính thường mở lại từ trạng thái treo chứ không tải lại trang.
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - last < 3600000) return;
    last = Date.now();
    navigator.serviceWorker.controller?.postMessage('check');
  });
}

/* Đã cài lên màn hình chính thì xin trình duyệt đừng tự xóa dữ liệu khi máy thiếu chỗ. */
if (installed) navigator.storage?.persist?.().catch(() => {});

go();
preloadFonts();
remindBackup();
syncSoon(1000);
startOffline();

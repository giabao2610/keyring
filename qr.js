/* Tạo ma trận mã QR: chế độ byte, mức sửa lỗi M, phiên bản 1–13 (tối đa 331 byte, đủ cho VietQR).
   Theo ISO/IEC 18004, cách dựng theo thư viện QR Code generator của Project Nayuki (MIT). */

const ECC_LEN = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22]; // số byte sửa lỗi mỗi khối
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9];

/* ----- Reed-Solomon trên GF(256) ----- */
function mul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) z = (z << 1) ^ ((z >>> 7) * 0x11D) ^ (((y >>> i) & 1) * x);
  return z;
}

function generator(degree) {
  const g = new Array(degree - 1).fill(0).concat(1);
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) g[j] = mul(g[j], root) ^ (g[j + 1] ?? 0);
    root = mul(root, 2);
  }
  return g;
}

function remainder(data, gen) {
  const r = gen.map(() => 0);
  for (const byte of data) {
    const f = byte ^ r.shift();
    r.push(0);
    gen.forEach((c, i) => { r[i] ^= mul(c, f); });
  }
  return r;
}

/* ----- Dung lượng ----- */
const alignCount = v => (v === 1 ? 0 : Math.floor(v / 7) + 2);

function rawModules(v) {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const a = alignCount(v);
    n -= (25 * a - 10) * a - 55;
    if (v >= 7) n -= 36;
  }
  return n;
}

const dataBytes = v => Math.floor(rawModules(v) / 8) - ECC_LEN[v] * BLOCKS[v];
const countBits = v => (v < 10 ? 8 : 16);

/* Dữ liệu + byte sửa lỗi, xen kẽ giữa các khối. */
function codewords(bytes, v) {
  const bits = [];
  const push = (value, len) => { for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  const size = dataBytes(v);
  push(4, 4);
  push(bytes.length, countBits(v));
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, size * 8 - bits.length));
  push(0, (8 - bits.length % 8) % 8);
  for (let pad = 0xEC; bits.length < size * 8; pad ^= 0xEC ^ 0x11) push(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  const raw = Math.floor(rawModules(v) / 8);
  const short = BLOCKS[v] - raw % BLOCKS[v];
  const shortLen = Math.floor(raw / BLOCKS[v]) - ECC_LEN[v];
  const gen = generator(ECC_LEN[v]);
  const blocks = [];
  for (let i = 0, k = 0; i < BLOCKS[v]; i++) {
    const part = data.slice(k, k += shortLen + (i < short ? 0 : 1));
    blocks.push({ part, ecc: remainder(part, gen) });
  }
  const out = [];
  for (let i = 0; i <= shortLen; i++) for (const b of blocks) if (i < b.part.length) out.push(b.part[i]);
  for (let i = 0; i < ECC_LEN[v]; i++) for (const b of blocks) out.push(b.ecc[i]);
  return out;
}

/* ----- Vẽ ----- */
const MASKS = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3,
  (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2,
];

function build(v, words, mask) {
  const size = v * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, on) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    grid[y][x] = !!on;
    fixed[y][x] = true;
  };
  const square = (cx, cy, r, on) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) set(cx + dx, cy + dy, on(Math.max(Math.abs(dx), Math.abs(dy))));
  };

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, d => d !== 2 && d !== 4);

  const n = alignCount(v);
  const pos = n ? [6] : [];
  const step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
  for (let p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
  pos.forEach((x, i) => pos.forEach((y, j) => {
    const corner = (i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0);
    if (!corner) square(x, y, 2, d => d !== 1);
  }));

  // Mức sửa lỗi M có mã 0 nên phần dữ liệu chỉ còn số của mặt nạ.
  let rem = mask;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const format = ((mask << 10) | rem) ^ 0x5412;
  const f = i => (format >>> i) & 1;
  for (let i = 0; i < 6; i++) set(8, i, f(i));
  set(8, 7, f(6)); set(8, 8, f(7)); set(7, 8, f(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, f(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, f(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, f(i));
  set(8, size - 8, true);

  if (v >= 7) {
    let r = v;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
    const bits = (v << 12) | r;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + i % 3, b = Math.floor(i / 3), on = (bits >>> i) & 1;
      set(a, b, on);
      set(b, a, on);
    }
  }

  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (const x of [right, right - 1]) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (fixed[y][x]) continue;
        const bit = i < words.length * 8 ? (words[i >>> 3] >>> (7 - (i & 7))) & 1 : 0;
        i++;
        grid[y][x] = !!(bit ^ (MASKS[mask](x, y) === 0 ? 1 : 0));
      }
    }
  }
  return grid;
}

/* Điểm phạt của chuẩn QR: càng thấp thì máy quét càng dễ đọc. */
function penalty(grid) {
  const size = grid.length;
  const lines = [...grid, ...grid.map((_, x) => grid.map(row => row[x]))].map(l => l.map(Number).join(''));
  let score = 0;
  for (const l of lines) {
    for (const run of l.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
    score += 40 * ((l.match(/(?=10111010000)/g) ?? []).length + (l.match(/(?=00001011101)/g) ?? []).length);
  }
  let dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    dark += grid[y][x];
    if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) score += 3;
  }
  return score + 10 * Math.floor(Math.abs(dark / size ** 2 - .5) * 20);
}

/* Trả về mảng hai chiều, true là ô đen. Chưa gồm viền trắng 4 ô mà mã cần có xung quanh. */
export function qrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  let v = 1;
  while (v < BLOCKS.length && 4 + countBits(v) + bytes.length * 8 > dataBytes(v) * 8) v++;
  if (v === BLOCKS.length) throw new Error('Nội dung quá dài cho mã QR');
  const words = codewords(bytes, v);
  return MASKS.map((_, mask) => build(v, words, mask))
    .map(grid => ({ grid, score: penalty(grid) }))
    .reduce((best, x) => (x.score < best.score ? x : best)).grid;
}

// 純函式：EXIF 讀取、白板排版、位置計算、檔名。不碰 DOM，node 可直接測。

// ---------- EXIF ----------
// 直接找 "Exif\0\0" + TIFF 標頭，所以 JPEG 和 HEIC 用同一套。
// 只認「拍攝時間」(0x9003) 與「數位化時間」(0x9004)；0x0132 是最後修改時間，
// 修過圖就會變，不能當拍攝時間。
export function readShotTime(buffer) {
  const b = new Uint8Array(buffer);
  for (let i = 0; i + 14 < b.length; i++) {
    if (b[i] !== 0x45 || b[i + 1] !== 0x78 || b[i + 2] !== 0x69 || b[i + 3] !== 0x66 || b[i + 4] || b[i + 5]) continue;
    try {
      const t = parseTiff(new DataView(buffer, i + 6));
      if (t) return t;
    } catch { /* 損壞或巧合的位元組，繼續往後找 */ }
  }
  return null;
}

function parseTiff(v) {
  const order = v.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const le = order === 0x4949;
  if (v.getUint16(2, le) !== 42) return null;
  const find = (ifd, tag) => {
    const n = v.getUint16(ifd, le);
    for (let k = 0; k < n; k++) {
      const p = ifd + 2 + k * 12;
      if (v.getUint16(p, le) === tag) return v.getUint32(p + 8, le);
    }
    return null;
  };
  const sub = find(v.getUint32(4, le), 0x8769);
  if (sub === null) return null;
  for (const tag of [0x9003, 0x9004]) {
    const at = find(sub, tag);
    if (at === null) continue;
    let s = '';
    for (let k = 0; k < 19; k++) s += String.fromCharCode(v.getUint8(at + k));
    const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(s);
    if (m && +m[1] > 1990 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) {
      return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` };
    }
  }
  return null;
}

export function nowShotTime(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    time: `${p(d.getHours())}:${p(d.getMinutes())}`,
  };
}

// ---------- 白板內容 ----------
// 每張照片一筆 rec：project, place, item, note, dateMode('photo'|'manual'), manualDate, shot
export function boardDate(rec) {
  if (rec.dateMode === 'manual') return (rec.manualDate || '').replaceAll('-', '/');
  return rec.shot ? `${rec.shot.date.replaceAll('-', '/')} ${rec.shot.time}` : '';
}

export function boardRows(rec) {
  return [
    ['工程名稱', rec.project],
    ['拍攝位置', rec.place],
    ['工項', rec.item],
    ['備註', rec.note],
    ['拍攝時間', boardDate(rec)],
  ];
}

// 用固定的虛擬寬度 1000 排版，預覽和輸出只差縮放倍率，換行位置一定相同。
export const BOARD = { W: 1000, head: 100, headFont: 54, font: 44, line: 60, padX: 22, padY: 16, label: 224, sign: 130 };

const TOKEN = /[A-Za-z0-9.,#%+\-\/()@~]+[、。，；：）」！？]*|\s|.[、。，；：）」！？]*/gu;

export function wrap(text, maxWidth, measure) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    const push = (piece) => {
      if (measure(line + piece) <= maxWidth) line += piece;
      else {
        if (line.trim()) out.push(line.trimEnd());
        line = piece.trim() ? piece : '';
      }
    };
    for (const tok of para.match(TOKEN) || []) {
      if (measure(tok) <= maxWidth) push(tok);
      else for (const ch of tok) push(ch); // 單一英數串比欄寬還長才拆字
    }
    out.push(line.trimEnd());
  }
  return out;
}

// 簽名板座標固定 1000×500。把有墨水的範圍等比縮放到 maxW×maxH、靠左置中；
// 放大上限 0.6，免得點一下變成一大塊。
export function fitSign(strokes, maxW, maxH) {
  const pts = strokes.flat();
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const k = Math.min(0.6, maxW / Math.max(w, 1), maxH / Math.max(h, 1));
  const top = (maxH - h * k) / 2;
  return strokes.map((s) => s.map(([x, y]) => [(x - x0) * k, top + (y - y0) * k]));
}

export function layoutBoard(rec, measure) {
  const textW = BOARD.W - BOARD.label - BOARD.padX * 2;
  let y = BOARD.head;
  const rows = boardRows(rec).map(([label, value]) => {
    const lines = wrap((value || '').trim(), textW, measure);
    const h = lines.length * BOARD.line + BOARD.padY * 2;
    const row = { label, lines, y, h };
    y += h;
    return row;
  });
  if (rec.sign?.length) {
    const h = BOARD.sign + BOARD.padY * 2;
    const sign = fitSign(rec.sign, textW, BOARD.sign).map((s) => s.map(([px, py]) => [px, py + BOARD.padY]));
    rows.push({ label: '簽名', lines: [], sign, y, h });
    y += h;
  }
  return { rows, h: y };
}

// size：相對於照片邊長的比例。fx/fy：0~1，剩餘空間的比例，換直橫比也不會跑出畫面。
export function placeBoard(rec, layoutH, W, H) {
  const s = Math.min((rec.size * Math.sqrt(W * H)) / BOARD.W, W / BOARD.W, H / layoutH);
  const w = BOARD.W * s;
  const h = layoutH * s;
  return { s, w, h, x: rec.fx * Math.max(0, W - w), y: rec.fy * Math.max(0, H - h) };
}

export const clamp01 = (n) => Math.min(1, Math.max(0, n));

// iOS Safari 的 canvas 上限約 1677 萬像素，超過會輸出空白圖。
export function outputSize(w, h, maxArea = 16_000_000) {
  const k = Math.min(1, Math.sqrt(maxArea / (w * h)));
  return { w: Math.floor(w * k), h: Math.floor(h * k) };
}

export function fileBase(rec, index) {
  const clean = (s) => (s || '').replace(/[\\/:*?"<>|\s\u0000-\u001f]+/g, '_').replace(/^[_.]+|[_.]+$/g, '').slice(0, 30);
  const d = rec.dateMode === 'manual' ? rec.manualDate : rec.shot && `${rec.shot.date}_${rec.shot.time}`;
  return [clean((d || '').replace(/[-:]/g, '')) || '未填日期', clean(rec.item) || '施工紀錄', String(index + 1).padStart(2, '0')].join('_');
}

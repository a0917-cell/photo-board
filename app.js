import { readShotTime, nowShotTime, layoutBoard, placeBoard, outputSize, fileBase, clamp01, BOARD, MAX_SIGN } from './core.js';

const $ = (id) => document.getElementById(id);
const FONT = 'system-ui,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';
const STORE = 'photo-board';
const TEXT = ['project', 'place', 'item', 'note'];
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const BATCH = 10; // iOS 分享選單一次塞太多大檔會失敗

const DEFAULTS = { project: '', place: '', item: '', note: '', dateMode: 'photo', manualDate: '', show: true, size: 0.5, clear: 0.3, fx: 0.98, fy: 0.98 };
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* 無痕模式或資料損壞：用預設值 */ }
let keepOriginal = saved.keepOriginal ?? true;

// draft：新照片會繼承的設定。沒有照片時，表單改的就是 draft。
let draft = { ...DEFAULTS, ...saved.draft, dateMode: 'photo', manualDate: '' };
const photos = []; // {rec, file, url, thumb, w, h, saved}
let cur = -1;
let busy = false;

const rec = () => (cur >= 0 ? photos[cur].rec : draft);

function persist() {
  try { localStorage.setItem(STORE, JSON.stringify({ draft, keepOriginal })); } catch { /* 存不了就只在這次有效 */ }
}

// ---------- 畫白板 ----------
const mctx = document.createElement('canvas').getContext('2d');
const measure = (s) => { mctx.font = `600 ${BOARD.font}px ${FONT}`; return mctx.measureText(s).width; };

// clear：0 = 不透明。只有外框和底色照比例變淡，格線淡一半，文字不變淡並加白邊，深色照片上也讀得到。
function drawBoard(ctx, lay, x, y, s, clear) {
  const text = (t, tx, ty) => {
    if (clear > 0) ctx.strokeText(t, tx, ty);
    ctx.fillText(t, tx, ty);
  };
  const { W, frame: F, label: L, padX } = BOARD;
  const left = F + L + padX;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.globalAlpha = 1 - clear;
  ctx.fillStyle = '#9aa4b8';
  ctx.beginPath();
  ctx.rect(0, 0, W, lay.h);
  ctx.rect(F, F, W - F * 2, lay.h - F * 2);
  ctx.fill('evenodd'); // 外框和白底不重疊，透明時才不會混色
  ctx.fillStyle = '#fff';
  ctx.fillRect(F, F, W - F * 2, lay.h - F * 2);

  ctx.globalAlpha = 1 - clear / 2;
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (const r of lay.rows.slice(1)) { ctx.moveTo(F, r.y); ctx.lineTo(W - F, r.y); }
  ctx.moveTo(F + L, F); ctx.lineTo(F + L, lay.h - F);
  ctx.rect(F, F, W - F * 2, lay.h - F * 2);
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 9;
  ctx.lineJoin = 'round';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${BOARD.font}px ${FONT}`;
  for (const r of lay.rows) {
    ctx.fillStyle = '#111';
    text(r.label, F + padX, r.y + r.h / 2 + 2);
    ctx.fillStyle = '#14245c';
    r.lines.forEach((t, i) => text(t, left, r.y + BOARD.padY + BOARD.line * (i + 0.5) + 2));
    if (!r.signs) continue;
    const ink = r.signs.flat();
    if (clear > 0) drawInk(ctx, ink, left, r.y, 15, '#fff');
    drawInk(ctx, ink, left, r.y, 6, '#111');
    ctx.fillStyle = '#8b93a3';
    for (const d of r.dividers) ctx.fillRect(left + d - 1, r.y + 12, 2, r.h - 24);
  }
  ctx.restore();
}

// 筆畫：折線取中點畫曲線，只點一下就是一個圓點
function drawInk(ctx, strokes, dx, dy, width, color) {
  ctx.save();
  ctx.translate(dx, dy);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const s of strokes) {
    ctx.moveTo(...s[0]);
    for (let i = 1; i < s.length - 1; i++) ctx.quadraticCurveTo(...s[i], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2);
    ctx.lineTo(...s.at(-1));
  }
  ctx.stroke();
  ctx.restore();
}

function paint() {
  const r = rec();
  const c = $('board');
  c.hidden = !r.show;
  const W = $('stage').clientWidth, H = $('stage').clientHeight;
  if (!r.show || !W || !H) return;
  const lay = layoutBoard(r, measure);
  const p = placeBoard(r, lay.h, W, H);
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(p.w * dpr);
  c.height = Math.round(p.h * dpr);
  Object.assign(c.style, { width: `${p.w}px`, height: `${p.h}px`, left: `${p.x}px`, top: `${p.y}px` });
  drawBoard(c.getContext('2d'), lay, 0, 0, c.width / BOARD.W, r.clear);
}

// ---------- 介面 ----------
function showDate() {
  const r = rec();
  const p = photos[cur];
  $('manualDate').hidden = r.dateMode !== 'manual';
  let text = '', warn = false;
  if (r.dateMode === 'manual') { warn = !r.manualDate; if (warn) text = '還沒選日期，白板上會是空白。'; }
  else if (!p) text = '會讀取照片裡記錄的拍攝時間。';
  else if (!r.shot) { text = '這張照片沒有拍攝時間（LINE 傳過的常會這樣），請自己選日期。'; warn = true; }
  else if (r.shot.source === 'camera') text = '照片沒有記錄時間，用的是剛才按下拍照後的時間。';
  else text = '取自照片裡記錄的拍攝時間。';
  $('dateHint').textContent = text;
  $('dateHint').classList.toggle('warn', warn);
}

function showStrip() {
  $('strip').replaceChildren(...photos.map((p, i) => {
    const b = document.createElement('button');
    b.setAttribute('aria-pressed', i === cur);
    b.setAttribute('aria-label', `第 ${i + 1} 張${p.saved ? '，已存' : ''}`);
    const im = new Image();
    im.src = p.thumb; im.alt = '';
    const s = document.createElement('span');
    s.textContent = p.saved ? '已存' : i + 1;
    b.append(im, s);
    b.onclick = () => select(i);
    return b;
  }));
  $('saveAll').disabled = !photos.length || busy;
  $('saveAll').textContent = photos.length ? `全部存 (${photos.length})` : '全部存';
  $('applyAll').hidden = photos.length < 2;
  $('tools').hidden = !photos.length;
  showSign();
}

function showSign() {
  const count = photos[cur]?.rec.sign?.length || 0;
  const n = photos.filter((p) => p.rec.sign).length;
  $('sign').disabled = !photos[cur] || count >= MAX_SIGN;
  $('sign').textContent = count ? '再加一位簽名' : '會同人員簽名';
  $('signClear').hidden = !count;
  $('signAll').hidden = !count || photos.length < 2;
  $('signHint').textContent = !photos[cur] ? '加入照片後，每張可以各自簽名。'
    : count && !rec().show ? '這張沒有疊上白板，簽名不會出現在照片上。'
    : `${count ? `這張有 ${count} 人簽名` : '這張還沒簽名'}${count >= MAX_SIGN ? '，已達上限' : ''}（共 ${photos.length} 張，已簽 ${n} 張）。關掉網頁就會清除。`;
}

const showClear = () => { $('clearOut').textContent = `${Math.round(rec().clear * 100)}%`; };

function select(i) {
  cur = i;
  const p = photos[i];
  const r = rec();
  $('stage').classList.toggle('empty', !p);
  $('photo').hidden = !p;
  if (p) $('photo').src = p.url; else $('photo').removeAttribute('src');
  for (const k of TEXT) $(k).value = r[k];
  document.querySelector(`[name=dateMode][value=${r.dateMode}]`).checked = true;
  $('manualDate').value = r.manualDate;
  $('show').checked = r.show;
  $('size').value = r.size;
  $('clear').value = r.clear;
  showClear();
  showDate();
  showStrip();
  paint();
}

// 改目前這張；下一張新照片也沿用（日期除外，每張各自判斷）
function change(patch) {
  Object.assign(rec(), patch);
  const { dateMode, manualDate, ...carry } = patch;
  Object.assign(draft, carry);
  const p = photos[cur];
  if (p?.saved) { p.saved = false; showStrip(); }
  persist();
  paint();
}

for (const k of TEXT) $(k).oninput = (e) => change({ [k]: e.target.value });
$('size').oninput = (e) => change({ size: +e.target.value });
$('clear').oninput = (e) => { change({ clear: +e.target.value }); showClear(); };
$('show').onchange = (e) => { change({ show: e.target.checked }); showSign(); };
$('keep').checked = keepOriginal;
$('keep').onchange = (e) => { keepOriginal = e.target.checked; persist(); };
for (const el of document.querySelectorAll('[name=dateMode]')) el.onchange = () => { change({ dateMode: el.value }); showDate(); };
$('manualDate').onchange = (e) => { change({ manualDate: e.target.value }); showDate(); };
$('applyAll').onclick = () => {
  const { shot, dateMode, manualDate, sign, ...same } = rec();
  for (const p of photos) { Object.assign(p.rec, same); p.saved = false; }
  showStrip();
  say(`已套用到 ${photos.length} 張，拍攝時間和簽名維持各自的。`);
};
$('remove').onclick = () => {
  const p = photos[cur];
  if (!p.saved && !confirm('這張還沒存到手機，確定移除？')) return;
  URL.revokeObjectURL(p.url);
  photos.splice(cur, 1);
  select(Math.min(cur, photos.length - 1));
};

// ---------- 簽名 ----------
// 只放在該張照片的 rec 裡，不經過 change()，所以不會寫進手機儲存，也不會帶到下一張。
function setSign(list, sign) {
  for (const p of list) { p.rec.sign = sign; p.saved = false; }
  showStrip();
  paint();
}
const PAD = { w: 1000, h: 500 };
let ink = [];
let pen = null;
function paintPad() {
  const c = $('pad');
  const k = (c.clientWidth * (window.devicePixelRatio || 1)) / PAD.w;
  c.width = Math.round(PAD.w * k);
  c.height = Math.round(PAD.h * k);
  const ctx = c.getContext('2d');
  ctx.scale(k, k);
  drawInk(ctx, ink, 0, 0, 10, '#111');
  $('padOk').disabled = $('padClear').disabled = !ink.length;
}
function addPoint(e) {
  const b = $('pad').getBoundingClientRect();
  const x = clamp01((e.clientX - b.left) / b.width) * PAD.w, y = clamp01((e.clientY - b.top) / b.height) * PAD.h;
  const s = ink.at(-1), q = s.at(-1);
  if (!q || Math.hypot(x - q[0], y - q[1]) >= 2) s.push([x, y]);
}
$('pad').onpointerdown = (e) => {
  if (pen !== null || e.button) return;
  pen = e.pointerId;
  $('pad').setPointerCapture(pen);
  ink.push([]);
  addPoint(e);
  paintPad();
};
$('pad').onpointermove = (e) => {
  if (pen !== e.pointerId) return;
  const all = e.getCoalescedEvents?.() ?? [];
  for (const q of all.length ? all : [e]) addPoint(q);
  paintPad();
};
$('pad').onpointerup = $('pad').onpointercancel = (e) => { if (pen === e.pointerId) pen = null; };
new ResizeObserver(() => { if ($('signDlg').open) paintPad(); }).observe($('pad'));
$('sign').onclick = () => { ink = []; pen = null; $('signDlg').showModal(); paintPad(); };
$('padClear').onclick = () => { ink = []; pen = null; paintPad(); };
$('padNo').onclick = () => $('signDlg').close();
$('padOk').onclick = () => { setSign([photos[cur]], [...(rec().sign || []), ink]); $('signDlg').close(); };
$('signClear').onclick = () => { const rest = rec().sign.slice(0, -1); setSign([photos[cur]], rest.length ? rest : null); };
$('signAll').onclick = async () => {
  const { sign } = rec();
  const other = photos.filter((p) => p.rec.sign && p.rec.sign !== sign).length;
  if (other && !await ask('會蓋掉其他簽名', `有 ${other} 張已經有不同的簽名，會換成這張的簽名。`, '全部換成這張的簽名')) return;
  setSign(photos, sign);
  say(`這張的簽名已用到 ${photos.length} 張照片。`);
};

let msgTimer;
function say(text) {
  $('msg').textContent = text;
  $('msg').hidden = false;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { $('msg').hidden = true; }, 5000);
}

// ---------- 拖曳 ----------
let drag = null;
$('board').onpointerdown = (e) => {
  if (drag) return;
  const c = $('board');
  c.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - c.offsetLeft, dy: e.clientY - c.offsetTop };
};
function moveTo(x, y) {
  const c = $('board'), st = $('stage'), r = rec();
  const freeX = st.clientWidth - c.offsetWidth, freeY = st.clientHeight - c.offsetHeight;
  change({ fx: freeX > 1 ? clamp01(x / freeX) : r.fx, fy: freeY > 1 ? clamp01(y / freeY) : r.fy });
}
const follow = (e) => {
  if (drag?.id !== e.pointerId || (e.clientX === drag.x && e.clientY === drag.y)) return;
  drag.x = e.clientX; drag.y = e.clientY;
  moveTo(e.clientX - drag.dx, e.clientY - drag.dy);
};
$('board').onpointermove = follow;
$('board').onpointerup = (e) => { follow(e); if (drag?.id === e.pointerId) drag = null; };
$('board').onpointercancel = (e) => { if (drag?.id === e.pointerId) drag = null; };
$('board').onkeydown = (e) => {
  const d = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
  if (!d) return;
  e.preventDefault();
  moveTo($('board').offsetLeft + d[0], $('board').offsetTop + d[1]);
};
new ResizeObserver(paint).observe($('stage'));

// ---------- 加入照片 ----------
async function decode(url) {
  const im = new Image();
  im.src = url;
  await im.decode();
  return im; // 瀏覽器已依 EXIF 轉正，naturalWidth/Height 是轉正後的
}

async function addFiles(files, fromCamera) {
  const takenAt = nowShotTime();
  let bad = 0, first = -1;
  for (const file of files) {
    const url = URL.createObjectURL(file);
    try {
      const im = await decode(url);
      const w = im.naturalWidth, h = im.naturalHeight;
      const c = document.createElement('canvas');
      const k = 160 / Math.min(w, h);
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      let shot = readShotTime(await file.arrayBuffer());
      if (!shot && fromCamera) shot = { ...takenAt, source: 'camera' };
      photos.push({ rec: { ...draft, shot }, file, url, thumb: c.toDataURL('image/jpeg', 0.7), w, h, saved: false });
      if (first < 0) first = photos.length - 1;
      showStrip();
    } catch {
      URL.revokeObjectURL(url);
      bad++;
    }
  }
  if (first >= 0) select(first);
  if (bad) say(`有 ${bad} 張這個瀏覽器打不開，沒有加入。`);
}
for (const [btn, input, cam] of [['shoot', 'camera', true], ['pick', 'album', false]]) {
  $(btn).onclick = () => $(input).click();
  $(input).onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    await addFiles(files, cam);
  };
}

// ---------- 存檔 ----------
async function render(p) {
  const im = await decode(p.url);
  const { w, h } = outputSize(p.w, p.h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(im, 0, 0, w, h);
  if (p.rec.show) {
    const lay = layoutBoard(p.rec, measure);
    const q = placeBoard(p.rec, lay.h, w, h);
    drawBoard(ctx, lay, q.x, q.y, q.s, p.rec.clear);
  }
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
  c.width = c.height = 0; // iOS 要主動釋放 canvas 記憶體
  if (!blob) throw new Error('輸出失敗');
  return blob;
}

async function outputs(p) {
  const base = fileBase(p.rec, photos.indexOf(p));
  const out = [new File([await render(p)], `${base}.jpg`, { type: 'image/jpeg' })];
  if (keepOriginal) {
    const ext = /\.[A-Za-z0-9]+$/.exec(p.file.name)?.[0] || '.jpg';
    out.push(new File([p.file], `${base}_原圖${ext}`, { type: p.file.type }));
  }
  return out;
}

function ask(title, text, go) {
  return new Promise((ok) => {
    const d = $('dlg');
    $('dlgTitle').textContent = title;
    $('dlgText').textContent = text;
    $('dlgGo').textContent = go;
    let answer = false;
    $('dlgGo').onclick = () => { answer = true; d.close(); };
    $('dlgNo').onclick = () => d.close();
    d.onclose = () => ok(answer);
    d.showModal();
  });
}

function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

// 回傳 true = 分享選單有完成。算圖太久時 iOS 會要求重新按一次，所以失敗就再問。
async function share(files, label) {
  for (;;) {
    try { await navigator.share({ files }); return true; }
    catch (e) {
      if (e.name === 'AbortError') return false;
      if (e.name !== 'NotAllowedError') throw e;
      if (!await ask('照片準備好了', `${label}按下面的按鈕，再選「儲存影像」。`, '存到手機')) return false;
    }
  }
}

async function save(list) {
  if (busy) return;
  const blank = list.filter(({ rec: r }) => r.show && (r.dateMode === 'manual' ? !r.manualDate : !r.shot)).length;
  if (blank && !await ask('有照片沒有日期', `${blank} 張的白板拍攝時間會是空白。`, '仍要存檔')) return;
  busy = true;
  for (const id of ['saveOne', 'saveAll', 'remove']) $(id).disabled = true;
  let done = 0;
  try {
    const step = isIOS ? Math.max(1, Math.floor(BATCH / (keepOriginal ? 2 : 1))) : 1;
    for (let i = 0; i < list.length; i += step) {
      const part = list.slice(i, i + step);
      say(`處理中 ${i + 1} / ${list.length}`);
      const files = [];
      for (const p of part) files.push(...await outputs(p));
      if (isIOS && navigator.canShare?.({ files })) {
        const label = list.length > step ? `第 ${i / step + 1} 批，共 ${Math.ceil(list.length / step)} 批。` : '';
        if (!await share(files, label)) break;
      } else {
        for (const f of files) { download(f); await new Promise((ok) => setTimeout(ok, 350)); }
      }
      for (const p of part) p.saved = true;
      done += part.length;
      showStrip();
    }
    say(done === list.length ? `${done} 張已送出存檔，請到相簿或下載資料夾確認。` : `已存 ${done} 張，還有 ${list.length - done} 張沒存。`);
  } catch (e) {
    say(`存檔失敗（已存 ${done} 張）：${e.message}`);
  } finally {
    busy = false;
    for (const id of ['saveOne', 'remove']) $(id).disabled = false;
    showStrip();
  }
}
$('saveOne').onclick = () => save([photos[cur]]);
$('saveAll').onclick = () => save([...photos]);

window.addEventListener('beforeunload', (e) => { if (photos.some((p) => !p.saved)) e.preventDefault(); });

// ---------- 啟動 ----------
$('inapp').hidden = !/ Line\/|FBAN|FBAV|Instagram/.test(navigator.userAgent);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* 沒有離線功能，其他照常 */ });
select(-1);

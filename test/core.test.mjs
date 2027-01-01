import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../core.js';
import { readShotTime, wrap, layoutBoard, placeBoard, outputSize, fileBase, boardDate } from '../core.js';

// 最小的 EXIF：IFD0 -> ExifIFD -> 指定 tag 的 ASCII 日期
function exif({ le = true, tag = 0x9003, text = '2026:12:31 09:05:30', ifd0Date = null }) {
  const v = new DataView(new ArrayBuffer(140));
  v.setUint16(0, le ? 0x4949 : 0x4d4d); v.setUint16(2, 42, le); v.setUint32(4, 8, le);
  const put = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  const entry = (p, t, type, n, val) => { v.setUint16(p, t, le); v.setUint16(p + 2, type, le); v.setUint32(p + 4, n, le); v.setUint32(p + 8, val, le); };
  v.setUint16(8, 2, le);
  entry(10, 0x0132, 2, 20, 100);
  entry(22, 0x8769, 4, 1, 50);
  v.setUint16(50, 1, le);
  entry(52, tag, 2, 20, 76);
  put(76, text);
  if (ifd0Date) put(100, ifd0Date);
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 0, 0x45, 0x78, 0x69, 0x66, 0, 0, ...new Uint8Array(v.buffer)]).buffer;
}

test('EXIF：大小端都讀得到拍攝時間', () => {
  for (const le of [true, false]) assert.deepEqual(readShotTime(exif({ le })), { date: '2026-12-31', time: '09:05' });
  assert.deepEqual(readShotTime(exif({ tag: 0x9004 })), { date: '2026-12-31', time: '09:05' });
});

test('EXIF：只有修改時間、空日期、沒有 EXIF、截斷檔，都回 null 而不是猜', () => {
  assert.equal(readShotTime(exif({ tag: 0x9999, ifd0Date: '2027:01:02 10:00:00' })), null);
  assert.equal(readShotTime(exif({ text: '0000:00:00 00:00:00' })), null);
  assert.equal(readShotTime(new Uint8Array(5000).buffer), null);
  assert.equal(readShotTime(exif({}).slice(0, 60)), null);
});

const m = (s) => [...s].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 5 : 10), 0);

test('換行：不超寬、字不漏、英數不拆、標點不在行首', () => {
  const s = '地下三層東側柱筋綁紮，SD420W 主筋檢查。';
  const lines = wrap(s, 80, m);
  assert.ok(lines.length > 1);
  assert.equal(lines.join('').replaceAll(' ', ''), s.replaceAll(' ', ''));
  assert.ok(lines.some((l) => l.includes('SD420W')));
  for (const l of lines) { assert.ok(m(l) <= 80, l); assert.doesNotMatch(l, /^[，。]/); }
  for (const l of wrap('A'.repeat(50), 80, m)) assert.ok(m(l) <= 80);
  for (let w = 60; w <= 300; w += 5) for (const l of wrap('主筋 #10，箍筋 #4@10cm，繫筋已補齊。', w, m)) assert.doesNotMatch(l, /^[，。]/, `寬 ${w}`);
  assert.deepEqual(wrap('一\n\n二', 80, m), ['一', '', '二']);
});

const rec = { project: 'P', place: 'L', item: '柱筋/綁紮', note: '', size: 0.5, fx: 1, fy: 1, dateMode: 'photo', shot: { date: '2026-12-31', time: '09:05' } };

test('白板永遠在照片內，備註很長也一樣', () => {
  for (const note of ['', '很長的備註'.repeat(200)])
    for (const [W, H] of [[4032, 3024], [3024, 4032], [4000, 900]])
      for (const f of [0, 0.5, 1]) {
        const lay = layoutBoard({ ...rec, note }, m);
        const p = placeBoard({ ...rec, size: 0.95, fx: f, fy: f }, lay.h, W, H);
        assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= W + 1e-6 && p.y + p.h <= H + 1e-6);
      }
});

test('輸出尺寸：一般照片不縮，4800 萬像素縮到 iOS 上限內', () => {
  assert.deepEqual(outputSize(4032, 3024), { w: 4032, h: 3024 });
  const o = outputSize(8064, 6048);
  assert.ok(o.w * o.h <= 16_000_000 && Math.abs(o.w / o.h - 4 / 3) < 0.001);
});

test('日期與檔名', () => {
  assert.equal(boardDate(rec), '2026-12-31 09:05');
  assert.equal(boardDate({ ...rec, dateMode: 'manual', manualDate: '2026-12-01' }), '2026-12-01');
  assert.equal(boardDate({ ...rec, shot: null }), '');
  assert.equal(fileBase(rec, 0), '20261231_0905_柱筋_綁紮_01');
  assert.equal(fileBase({ ...rec, shot: null, item: '' }, 11), '未填日期_施工紀錄_12');
});

test('白板欄位名稱與順序', () => {
  const all = ['工程名稱', '位置', '工項', '內容', '會同人員', '拍攝時間'];
  const signed = layoutBoard({ ...rec, sign: [[[[0, 0], [9, 9]]]] }, m);
  for (const r of [rec, { ...rec, sign: null }, { ...rec, sign: [] }]) {
    const lay = layoutBoard(r, m);
    assert.deepEqual(lay.rows.map((x) => x.label), all);
    assert.deepEqual(lay.rows[4].signs, []);
    assert.deepEqual(lay.rows[4].dividers, []);
    assert.equal(lay.h, signed.h); // 簽名前後白板一樣高，不會跳動
  }
  assert.deepEqual(signed.rows.map((x) => x.label), all);
});

test('會同人員：1 到 4 人並排，不出格、不重疊，分隔線在兩人中間', () => {
  const B = core.BOARD;
  const maxW = B.W - B.frame * 2 - B.label - B.padX * 2;
  const shapes = [[[[100, 50], [900, 450]]], [[[500, 10], [500, 490]]], [[[0, 250], [1000, 250]]], [[[500, 250]]]];
  const sets = [...shapes.map((x) => [x]), shapes.slice(0, 2), shapes, Array(4).fill(shapes[2])];
  for (const sign of sets) {
    const { rows, h } = layoutBoard({ ...rec, sign }, m);
    const row = rows.at(-2);
    assert.equal(rows.at(-1).y, row.y + row.h);
    assert.equal(h, rows.at(-1).y + rows.at(-1).h + B.frame);
    assert.equal(row.signs.length, sign.length);
    assert.equal(row.dividers.length, sign.length - 1);
    for (const [x, y] of row.signs.flat(2)) assert.ok(x >= 0 && x <= maxW + 1e-6 && y >= 0 && y <= row.h, `${x},${y}`);
    row.dividers.forEach((d, i) => {
      assert.ok(Math.max(...row.signs[i].flat().map((q) => q[0])) < d);
      assert.ok(Math.min(...row.signs[i + 1].flat().map((q) => q[0])) > d);
    });
  }
});

test('簽名：縮放後比例不變形，極小的筆畫不會被放到滿格', () => {
  const [[a, b]] = core.fitSign([[[100, 100], [500, 300]]], 700, 130);
  assert.ok(Math.abs((b[0] - a[0]) / (b[1] - a[1]) - 2) < 1e-9);
  const [[c, d]] = core.fitSign([[[500, 250], [502, 251]]], 700, 130);
  assert.ok(Math.hypot(d[0] - c[0], d[1] - c[1]) < 10);
});

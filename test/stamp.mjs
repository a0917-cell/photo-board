// 檢查 sw.js 的 VERSION 是否等於目前檔案內容的雜湊；--write 會更新它。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root));
const sw = read('sw.js').toString();
const files = ['index.html', 'app.js', 'core.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const h = createHash('sha256');
for (const f of files) h.update(/png$/.test(f) ? read(f) : read(f).toString().replaceAll('\r\n', '\n'));
h.update(sw.replace(/const VERSION = .*/, '').replaceAll('\r\n', '\n'));
const want = h.digest('hex').slice(0, 12);
const have = /const VERSION = '(.*)'/.exec(sw)[1];

if (process.argv.includes('--write')) {
  writeFileSync(new URL('sw.js', root), sw.replace(/const VERSION = .*/, `const VERSION = '${want}';`));
  console.log(`VERSION ${have} -> ${want}`);
} else if (have !== want) {
  console.error(`sw.js VERSION 過期：${have}，應為 ${want}。執行 node test/stamp.mjs --write`);
  process.exit(1);
} else console.log(`VERSION ${have} 正確`);

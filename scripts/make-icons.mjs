// Tạo icon PNG từ icon.svg bằng Chrome (Playwright).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const svg = readFileSync(new URL('../public/icons/icon.svg', import.meta.url), 'utf8');
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
for (const [name, size, pad] of [['icon-192.png', 192, 0], ['icon-512.png', 512, 0], ['icon-maskable-512.png', 512, 0.12]]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent('<body style="margin:0;background:#0b1020;display:grid;place-items:center;width:' + size + 'px;height:' + size + 'px">' + svg.replace('<svg ', '<svg style="width:' + size * (1 - pad * 2) + 'px;height:' + size * (1 - pad * 2) + 'px" ') + '</body>');
  await p.screenshot({ path: new URL('../public/icons/' + name, import.meta.url).pathname });
}
await b.close();

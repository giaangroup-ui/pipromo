import { test, expect, Page } from '@playwright/test';
import { mkdirSync, existsSync } from 'node:fs';

// Thư mục ra (ngoài repo). Đặt qua biến môi trường để không ghi vào repo.
const OUT = process.env.PIPROMO_OUT || 'test-results/pipromo';
const SHOTS = OUT + '/screens';
const AI = process.env.PIPROMO_AI || '';
const ASSETS = process.env.PIPROMO_ASSETS || '';
mkdirSync(SHOTS, { recursive: true });

async function open(page: Page) {
  await page.goto(AI ? '?ai=' + encodeURIComponent(AI) : '');
  await expect(page.locator('.top .logo b')).toHaveText('PiPromo');
}
async function demo(page: Page) {
  await page.getByRole('button', { name: 'Danh sách dự án' }).click();
  await page.locator('#btn-demo').click();
  await expect(page.locator('.proj-name')).toContainText('Khách sạn mẫu');
}

test('PWA: manifest, service worker, giao diện mobile', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const man = await (await request.get('manifest.webmanifest')).json();
  expect(man.short_name).toBe('PiPromo'); expect(man.icons.length).toBeGreaterThanOrEqual(3); expect(man.display).toBe('standalone');
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()), null, { timeout: 20000 });
  await demo(page);
  const names = ['1-thong-tin', '2-hinh-anh', '3-ban-do', '4-kich-ban', '5-am-thanh', '6-xuat-video'];
  for (let i = 0; i < 6; i++) {
    await page.evaluate((i) => (window as any).__pipromo.go(i), i);
    await page.waitForTimeout(i === 2 ? 3500 : 1200);
    await page.screenshot({ path: SHOTS + '/mobile-' + names[i] + '.png', fullPage: i !== 2 });
  }
});

test('Giao diện desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page); await demo(page);
  for (const [i, n] of [[0, 'thong-tin'], [2, 'ban-do'], [3, 'kich-ban'], [4, 'am-thanh'], [5, 'xuat-video']] as [number, string][]) {
    await page.evaluate((i) => (window as any).__pipromo.go(i), i);
    await page.waitForTimeout(i === 2 ? 3500 : 1500);
    await page.screenshot({ path: SHOTS + '/desktop-' + i + '-' + n + '.png', fullPage: false });
  }
});

test('Xuất video mẫu 9:16 và 16:9 (AI kịch bản + giọng đọc nếu có)', async ({ page }) => {
  test.skip(!process.env.PIPROMO_EXPORT, 'Đặt PIPROMO_EXPORT=1 để chạy xuất video');
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page); await demo(page);
  if (ASSETS && existsSync(ASSETS + '/flycam-clip.mp4')) {
    await page.evaluate(() => (window as any).__pipromo.go(1));
    await page.locator('input[data-kind="clip"]').setInputFiles(ASSETS + '/flycam-clip.mp4');
    await page.waitForTimeout(1500);
    await page.locator('input[data-kind="interview"]').setInputFiles(ASSETS + '/interview.mp4');
    await page.waitForTimeout(1500);
  }
  await page.evaluate(() => (window as any).__pipromo.go(3));
  await page.getByRole('button', { name: '↻ Cập nhật phân cảnh' }).click();
  const ai = await page.evaluate(() => (window as any).__pipromo.aiStatus());
  console.log('AI status:', ai);
  if (ai === 'ready') {
    await page.getByRole('button', { name: '✦ AI viết kịch bản' }).click();
    await expect(page.getByRole('button', { name: '✦ AI viết kịch bản' })).toBeEnabled({ timeout: 120000 });
    await page.getByRole('button', { name: '🔊 AI đọc tất cả' }).click();
    await expect(page.getByRole('button', { name: '🔊 AI đọc tất cả' })).toBeEnabled({ timeout: 600000 });
    const scenes = await page.evaluate(() => (window as any).__pipromo.project.scenes.map((s: any) => ({ id: s.id, n: s.narration.length, tts: !!s.ttsId && s.ttsText === s.narration.trim() })));
    console.log('Scenes:', JSON.stringify(scenes));
  }
  await page.screenshot({ path: SHOTS + '/desktop-3-kich-ban-ai.png', fullPage: true });
  await page.evaluate(() => (window as any).__pipromo.go(5));
  await page.locator('[data-aspect="16:9"]').click();
  await page.locator('#btn-export').click();
  for (const a of ['9:16', '16:9']) {
    const link = page.locator('[data-download="' + a + '"]');
    await expect(link).toBeVisible({ timeout: 25 * 60 * 1000 });
  }
  for (const a of ['9:16', '16:9']) {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-download="' + a + '"]').click()]);
    await dl.saveAs(OUT + '/' + dl.suggestedFilename());
    console.log('Saved', OUT + '/' + dl.suggestedFilename());
  }
  await page.screenshot({ path: SHOTS + '/desktop-6-da-xuat.png', fullPage: true });
  console.log('Timeline:', await page.evaluate(() => (window as any).__pipromo.lastTimeline));
});

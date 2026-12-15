// Ảnh vệ tinh cho cảnh bản đồ trong video: tải ô ảnh (tile) Esri World Imagery và vẽ zoom mượt lên canvas.
import type { ProjectMap } from './types';

export const ESRI_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const ESRI_ATTR = 'Ảnh vệ tinh © Esri, Maxar, Earthstar Geographics, cộng đồng GIS';

export function world0(lat: number, lng: number): [number, number] {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [((lng + 180) / 360) * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256];
}

export interface MapRig { zStart: number; zEnd: number; zDetail: number; c0: [number, number]; poly0: [number, number][]; tiles: Map<string, ImageBitmap> }

// Ô "Map data not yet available" của Esri là ảnh xám gần như đồng màu: phát hiện bằng độ biến thiên điểm ảnh.
const probe = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true }) : null;
function isPlaceholder(b: ImageBitmap): boolean {
  if (!probe) return false;
  probe.drawImage(b, 0, 0, 16, 16); const d = probe.getImageData(0, 0, 16, 16).data;
  let s = 0, s2 = 0, sat = 0; const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; s += l; s2 += l * l; sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); }
  const sd = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
  return sd < 9 && sat / n < 10;
}

async function loadTile(z: number, x: number, y: number): Promise<ImageBitmap | null> {
  try {
    const r = await fetch(ESRI_URL.replace('{z}', String(z)).replace('{y}', String(y)).replace('{x}', String(x)), { mode: 'cors' });
    if (!r.ok) return null;
    const b = await r.blob();
    if (b.size < 1200) return null; // ô trống
    const bmp = await createImageBitmap(b);
    return isPlaceholder(bmp) ? (bmp.close(), null) : bmp;
  } catch { return null; }
}

function tileRange(rig: { c0: [number, number] }, L: number, W: number, H: number, sMin: number) {
  const cx = rig.c0[0] * 2 ** L, cy = rig.c0[1] * 2 ** L;
  const hw = W / 2 / sMin + 256, hh = H / 2 / sMin + 256; const n = 2 ** L;
  const out: [number, number][] = [];
  for (let x = Math.floor((cx - hw) / 256); x <= Math.floor((cx + hw) / 256); x++)
    for (let y = Math.max(0, Math.floor((cy - hh) / 256)); y <= Math.min(n - 1, Math.floor((cy + hh) / 256)); y++) out.push([((x % n) + n) % n, y]);
  return out;
}

export async function prepareMap(m: ProjectMap, W: number, H: number, onProgress?: (f: number) => void): Promise<MapRig> {
  const poly0 = m.polygon.map(([la, ln]) => world0(la, ln));
  const xs = poly0.map((p) => p[0]), ys = poly0.map((p) => p[1]);
  const w0 = Math.max(1e-9, Math.max(...xs) - Math.min(...xs)), h0 = Math.max(1e-9, Math.max(...ys) - Math.min(...ys));
  const c0: [number, number] = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2];
  const fitZ = Math.log2(Math.min((W * 0.55) / w0, (H * 0.42) / h0));
  let zDetail = Math.min(19, Math.ceil(Math.min(fitZ, 19)));
  const tiles = new Map<string, ImageBitmap>();
  const fetchLevel = async (L: number, sMin: number, done: () => void) => {
    const list = tileRange({ c0 }, L, W, H, sMin); let ok = 0, i = 0;
    const worker = async () => { while (i < list.length) { const [x, y] = list[i++]; const b = await loadTile(L, x, y); if (b) { tiles.set(L + '/' + x + '/' + y, b); ok++; } done(); } };
    await Promise.all(Array.from({ length: 8 }, worker));
    return { ok, total: list.length };
  };
  // Thử mức chi tiết; nếu thiếu dữ liệu thì hạ mức.
  let total = 0, got = 0; const tick = () => { got++; onProgress?.(Math.min(0.99, got / Math.max(1, total))); };
  for (;;) {
    total += tileRange({ c0 }, zDetail, W, H, Math.SQRT1_2).length;
    const r = await fetchLevel(zDetail, Math.SQRT1_2, tick);
    if (r.ok / r.total > 0.7 || zDetail <= 14) break;
    zDetail--;
  }
  const zEnd = Math.min(fitZ, zDetail + 1.1); // cho phép phóng to ảnh tối đa ~2,1 lần khi vùng đó thiếu ảnh chi tiết
  const zStart = zEnd - 4.5;
  const levels: number[] = [];
  for (let L = zDetail - 1; L >= Math.floor(zStart) - 1; L--) levels.push(L);
  total += levels.reduce((a, L) => a + tileRange({ c0 }, L, W, H, Math.SQRT1_2).length, 0);
  for (const L of levels) await fetchLevel(L, Math.SQRT1_2, tick);
  onProgress?.(1);
  return { zStart, zEnd, zDetail, c0, poly0, tiles };
}

export function drawMap(ctx: CanvasRenderingContext2D, rig: MapRig, zf: number, W: number, H: number) {
  ctx.fillStyle = '#1b2a1e'; ctx.fillRect(0, 0, W, H);
  const Lc = Math.max(1, Math.min(rig.zDetail, Math.round(zf)));
  for (const L of [Lc - 2, Lc - 1, Lc]) {
    const s = 2 ** (zf - L); const cx = rig.c0[0] * 2 ** L, cy = rig.c0[1] * 2 ** L; const n = 2 ** L;
    const x0 = Math.floor((cx - W / 2 / s) / 256), x1 = Math.floor((cx + W / 2 / s) / 256);
    const y0 = Math.floor((cy - H / 2 / s) / 256), y1 = Math.floor((cy + H / 2 / s) / 256);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const b = rig.tiles.get(L + '/' + (((x % n) + n) % n) + '/' + y); if (!b) continue;
      const dx = (x * 256 - cx) * s + W / 2, dy = (y * 256 - cy) * s + H / 2;
      ctx.drawImage(b, Math.floor(dx), Math.floor(dy), Math.ceil(256 * s) + 1, Math.ceil(256 * s) + 1);
    }
  }
}

export function toScreen(rig: MapRig, p0: [number, number], zf: number, W: number, H: number): [number, number] {
  const k = 2 ** zf; return [(p0[0] - rig.c0[0]) * k + W / 2, (p0[1] - rig.c0[1]) * k + H / 2];
}

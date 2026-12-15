// Bộ dựng khung hình (Canvas 2D) cho từng phân cảnh: Ken Burns, bản đồ khoanh lô, số liệu động, lower-third, logo, phụ đề.
import type { Project, Scene, BrandCfg } from './types';
import { MapRig, drawMap, toScreen, ESRI_ATTR } from './tiles';

export interface Res { images: Map<string, ImageBitmap>; videos: Map<string, HTMLVideoElement>; logo?: ImageBitmap; map?: MapRig }
export interface TimedScene { scene: Scene; start: number; dur: number; voiceDur: number; idx: number; /** phỏng vấn: thời gian lời dẫn trước khi clip chạy */ lead: number }
export interface RenderCtx { W: number; H: number; project: Project; brand: BrandCfg; res: Res; timeline: TimedScene[]; total: number }

const FONT = '"Be Vietnam Pro", system-ui, sans-serif';
const f = (w: number, px: number) => w + ' ' + Math.round(px) + 'px ' + FONT;
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
const easeInOut = (x: number) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const prog = (t: number, a: number, b: number) => clamp((t - a) / (b - a));

function hexA(hex: string, a: number) {
  const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}
function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function spacing(ctx: CanvasRenderingContext2D, px: number) { (ctx as any).letterSpacing = px + 'px'; }

export function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []; let line = '';
  for (const w of text.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line); return out;
}

/** Ảnh phủ kín khung với chuyển động Ken Burns. */
function cover(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, W: number, H: number, t: number, variant: number, zoom = 0.14) {
  const iw = (img as any).videoWidth || img.width, ih = (img as any).videoHeight || img.height; if (!iw || !ih) return;
  const base = Math.max(W / iw, H / ih);
  const zin = variant % 2 === 0; const s = base * (zin ? 1.04 + zoom * t : 1.04 + zoom * (1 - t));
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.5]]; const d = dirs[variant % dirs.length];
  const slackX = Math.max(0, iw * s - W) / 2, slackY = Math.max(0, ih * s - H) / 2;
  const ox = d[0] * slackX * (t - 0.5) * 0.9, oy = d[1] * slackY * (t - 0.5) * 0.9;
  ctx.drawImage(img, (W - iw * s) / 2 + ox, (H - ih * s) / 2 + oy, iw * s, ih * s);
}
function contain(ctx: CanvasRenderingContext2D, img: ImageBitmap, x: number, y: number, w: number, h: number, scale = 1) {
  const s = Math.min(w / img.width, h / img.height) * scale; const iw = img.width * s, ih = img.height * s;
  ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}
function vignette(ctx: CanvasRenderingContext2D, W: number, H: number, a = 0.55) {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,' + a * 0.5 + ')'); g.addColorStop(0.35, 'rgba(0,0,0,0)'); g.addColorStop(0.65, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + a + ')');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
function fallbackBg(ctx: CanvasRenderingContext2D, W: number, H: number, color: string, t: number) {
  const g = ctx.createRadialGradient(W * (0.3 + 0.2 * t), H * 0.3, 10, W / 2, H / 2, Math.max(W, H));
  g.addColorStop(0, hexA(color, 0.55)); g.addColorStop(1, '#070b16'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

/** Tách số trong chuỗi để chạy số (vd "2.488 m²" -> 0..2488 theo kiểu vi-VN). */
export function countUp(value: string, p: number): string {
  const m = /(\d{1,3}(?:[.\s]\d{3})+|\d+(?:,\d+)?)/.exec(value); if (!m) return value;
  const raw = m[1]; const hasDec = raw.includes(','); const num = parseFloat(raw.replace(/[.\s]/g, '').replace(',', '.'));
  if (!isFinite(num)) return value;
  const cur = num * easeOut(p);
  const txt = hasDec ? cur.toLocaleString('vi-VN', { minimumFractionDigits: (raw.split(',')[1] || '').length, maximumFractionDigits: (raw.split(',')[1] || '').length }) : Math.round(cur).toLocaleString('vi-VN');
  return value.slice(0, m.index) + (p >= 1 ? raw : txt) + value.slice(m.index + raw.length);
}

function glowText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = '#fff', blur = 18) {
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = blur; ctx.shadowOffsetY = 3; ctx.fillStyle = color; ctx.fillText(text, x, y); ctx.restore();
}

export function initials(name: string) { const p = name.split(/[-\s]+/).filter(Boolean); return (p[0] || 'GA').slice(0, 3).toUpperCase(); }

/** Dấu thương hiệu dạng chữ (khi chưa tải logo). */
export function drawBrandMark(ctx: CanvasRenderingContext2D, b: BrandCfg, logo: ImageBitmap | undefined, x: number, y: number, h: number, align: 'right' | 'center', showName = true) {
  ctx.save();
  if (logo) {
    const w = (logo.width / logo.height) * h; const lx = align === 'right' ? x - w : x - w / 2;
    ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = h * 0.2; ctx.drawImage(logo, lx, y, w, h); ctx.restore(); return w;
  }
  const ini = initials(b.name); ctx.font = f(800, h * 0.5); spacing(ctx, h * 0.02);
  const boxW = Math.max(h, ctx.measureText(ini).width + h * 0.45);
  const rest = b.name.length > ini.length ? b.name.slice(ini.length).replace(/^[-\s]+/, '') : '';
  ctx.font = f(700, h * 0.36); spacing(ctx, h * 0.06); const restW = showName && rest ? ctx.measureText(rest).width + h * 0.25 : 0;
  const total = boxW + restW; let lx = align === 'right' ? x - total : x - total / 2;
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = h * 0.25;
  rr(ctx, lx, y, boxW, h, h * 0.16); ctx.fillStyle = 'rgba(8,12,24,0.55)'; ctx.fill();
  ctx.lineWidth = Math.max(2, h * 0.06); ctx.strokeStyle = b.color; ctx.stroke(); ctx.shadowBlur = 0;
  ctx.font = f(800, h * 0.5); spacing(ctx, h * 0.02); ctx.fillStyle = b.color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(ini, lx + boxW / 2, y + h * 0.53);
  if (restW) { ctx.font = f(700, h * 0.36); spacing(ctx, h * 0.06); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(rest, lx + boxW + h * 0.22, y + h * 0.53); }
  ctx.restore(); return total;
}

async function seek(v: HTMLVideoElement, t: number) {
  const d = v.duration || 0; const target = d ? Math.min(Math.max(0, t), Math.max(0, d - 0.05)) : 0;
  if (Math.abs(v.currentTime - target) < 0.001 && v.readyState >= 2) return;
  await new Promise<void>((res) => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = target; setTimeout(done, 2000); });
}

function chip(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, u: number, color: string, a = 1) {
  ctx.save(); ctx.globalAlpha *= a; ctx.font = f(700, 28 * u); spacing(ctx, 3 * u);
  const w = ctx.measureText(text).width + 44 * u; rr(ctx, x, y, w, 56 * u, 12 * u); ctx.fillStyle = 'rgba(8,12,24,0.6)'; ctx.fill();
  ctx.fillStyle = color; ctx.fillRect(x, y, 7 * u, 56 * u); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(text, x + 24 * u, y + 29 * u);
  ctx.restore();
}

// ——— Các phân cảnh ———
async function drawScene(ctx: CanvasRenderingContext2D, rc: RenderCtx, ts: TimedScene, t: number) {
  const { W, H, project: p, brand, res } = rc; const s = ts.scene; const u = Math.min(W, H) / 1080; const portrait = H > W;
  const n = t / ts.dur; const img = (i = 0) => res.images.get(s.assetIds[i]);
  ctx.save(); ctx.textBaseline = 'alphabetic'; spacing(ctx, 0);
  switch (s.type) {
    case 'intro': {
      const im = img(); if (im) cover(ctx, im, W, H, n, ts.idx, 0.12); else fallbackBg(ctx, W, H, brand.color, n);
      vignette(ctx, W, H, 0.75);
      const a = easeOut(prog(t, 0.3, 1.2)); const cw = portrait ? W * 0.86 : W * 0.42; const cx = portrait ? (W - cw) / 2 : W - cw - 80 * u;
      ctx.font = f(800, (portrait ? 84 : 70) * u); const lines = wrap(ctx, (p.name || 'Tên dự án').toUpperCase(), cw - 80 * u).slice(0, 4);
      const lh = (portrait ? 98 : 84) * u; const ch = 120 * u + lines.length * lh + 90 * u; const cy = portrait ? H * 0.58 : (H - ch) / 2;
      ctx.globalAlpha = a; ctx.translate((1 - a) * 120 * u, 0);
      rr(ctx, cx, cy, cw, ch, 26 * u); ctx.fillStyle = 'rgba(6,10,22,0.55)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2 * u; ctx.stroke();
      ctx.fillStyle = brand.color; ctx.fillRect(cx + 40 * u, cy + 52 * u, 64 * u * easeOut(prog(t, 0.6, 1.4)), 6 * u);
      ctx.font = f(700, 30 * u); spacing(ctx, 6 * u); ctx.fillStyle = brand.color; ctx.fillText('DỰ ÁN', cx + 120 * u, cy + 66 * u); spacing(ctx, 0);
      ctx.font = f(800, (portrait ? 84 : 70) * u);
      lines.forEach((l, i) => { ctx.globalAlpha = a * easeOut(prog(t, 0.6 + i * 0.15, 1.3 + i * 0.15)); glowText(ctx, l, cx + 40 * u, cy + 120 * u + (i + 0.8) * lh, '#fff', 10); });
      ctx.globalAlpha = a * easeOut(prog(t, 1.2, 2)); ctx.font = f(500, 34 * u); ctx.fillStyle = 'rgba(255,255,255,0.88)';
      const loc = wrap(ctx, '⌖  ' + (p.location || ''), cw - 80 * u)[0] || ''; ctx.fillText(loc, cx + 40 * u, cy + ch - 40 * u);
      break;
    }
    case 'map': {
      const rig = res.map;
      if (!rig) { fallbackBg(ctx, W, H, brand.color, n); break; }
      const zE = Math.min(ts.dur * 0.45, 5.5); const zp = easeInOut(prog(t, 0, zE)); const zf = rig.zStart + (rig.zEnd - rig.zStart) * zp;
      drawMap(ctx, rig, zf, W, H);
      ctx.fillStyle = 'rgba(0,0,0,' + (0.12 + 0.1 * (1 - zp)) + ')'; ctx.fillRect(0, 0, W, H);
      const pts = rig.poly0.map((q) => toScreen(rig, q, zf, W, H));
      const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
      // Ghim vị trí khi đang zoom
      const pinA = 1 - prog(t, zE - 0.8, zE);
      if (pinA > 0) { ctx.save(); ctx.globalAlpha = pinA; const r = 26 * u; const bob = Math.sin(t * 5) * 6 * u;
        ctx.fillStyle = '#e53935'; ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 12 * u; ctx.beginPath(); ctx.arc(cx, cy - 2.2 * r + bob, r, Math.PI * 0.85, Math.PI * 2.15); ctx.lineTo(cx, cy + bob); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy - 2.2 * r + bob, r * 0.4, 0, 7); ctx.fill(); ctx.restore(); }
      // Ranh giới vẽ dần + nhấp nháy
      const bp = prog(t, zE - 0.6, zE + 1.6);
      if (bp > 0) {
        const per: number[] = []; let L = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; const d = Math.hypot(b[0] - a[0], b[1] - a[1]); per.push(d); L += d; }
        const pulse = 0.5 + 0.5 * Math.sin(t * 4.2);
        ctx.save(); ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath();
        ctx.fillStyle = 'rgba(40,140,255,' + (0.12 + 0.12 * pulse) * easeOut(prog(t, zE + 0.6, zE + 1.6)) + ')'; ctx.fill();
        ctx.setLineDash([L * easeOut(bp), L + 10]); ctx.lineJoin = 'round';
        ctx.shadowColor = 'rgba(80,170,255,1)'; ctx.shadowBlur = (18 + 22 * pulse) * u; ctx.strokeStyle = 'rgba(120,200,255,0.95)'; ctx.lineWidth = (5 + 3 * pulse) * u; ctx.stroke();
        ctx.shadowBlur = 0; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2 * u; ctx.stroke(); ctx.restore();
      }
      // Diện tích ở giữa lô
      const ap = prog(t, zE + 1.2, zE + 2.8);
      if (ap > 0 && p.area) { ctx.save(); ctx.globalAlpha = easeOut(ap * 2); ctx.font = f(800, 64 * u); ctx.textAlign = 'center'; glowText(ctx, countUp(p.area, ap), cx, cy + 22 * u, '#fff', 20); ctx.restore(); }
      // Mũi tên giáp ranh
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
      const sides: [string, string, number, number, number, number][] = [
        ['Bắc', p.sides.north, cx, by0, 0, -1], ['Nam', p.sides.south, cx, by1, 0, 1], ['Đông', p.sides.east, bx1, cy, 1, 0], ['Tây', p.sides.west, bx0, cy, -1, 0]];
      let k = 0;
      for (const [dir, name, ex, ey, dx, dy] of sides) {
        if (!name.trim()) continue; const sp = easeOut(prog(t, zE + 2.4 + k * 0.5, zE + 3.2 + k * 0.5)); k++; if (sp <= 0) continue;
        const len = (dx ? 150 : 130) * u; const tx = ex + dx * (len + 20 * u), ty = ey + dy * (len + 20 * u);
        ctx.save(); ctx.globalAlpha = sp; ctx.strokeStyle = '#ffd54f'; ctx.fillStyle = '#ffd54f'; ctx.lineWidth = 5 * u; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 8 * u;
        const ax = ex + dx * 14 * u, ay = ey + dy * 14 * u; const sx = ax + dx * len * sp, sy = ay + dy * len * sp;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ax, ay); ctx.stroke();
        const ah = 20 * u; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + dx * ah - dy * ah * 0.6, ay + dy * ah - dx * ah * 0.6); ctx.lineTo(ax + dx * ah + dy * ah * 0.6, ay + dy * ah + dx * ah * 0.6); ctx.closePath(); ctx.fill();
        ctx.font = f(700, 30 * u); const label = name; const sub = 'Phía ' + dir; const tw = Math.max(ctx.measureText(label).width, 120 * u) + 40 * u; const th = 92 * u;
        let lx = tx - (dx === 0 ? tw / 2 : dx < 0 ? tw : 0), ly = ty - (dy === 0 ? th / 2 : dy < 0 ? th : 0);
        lx = clamp(lx, 24 * u, W - tw - 24 * u); ly = clamp(ly, 110 * u, H - th - 90 * u);
        rr(ctx, lx, ly, tw, th, 14 * u); ctx.fillStyle = 'rgba(8,12,24,0.78)'; ctx.fill(); ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffd54f'; ctx.font = f(600, 22 * u); ctx.textAlign = 'left'; ctx.fillText(sub.toUpperCase(), lx + 20 * u, ly + 34 * u);
        ctx.fillStyle = '#fff'; ctx.font = f(700, 30 * u); ctx.fillText(label, lx + 20 * u, ly + 72 * u); ctx.restore();
      }
      chip(ctx, 'VỊ TRÍ DỰ ÁN', 40 * u, (portrait ? 150 : 50) * u, u, brand.color, easeOut(prog(t, 0.2, 0.8)));
      ctx.font = f(500, 18 * u); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.textAlign = 'left'; ctx.shadowColor = '#000'; ctx.shadowBlur = 4; ctx.fillText(ESRI_ATTR, 18 * u, H - 16 * u);
      break;
    }
    case 'figures': {
      const im = img(); if (im) cover(ctx, im, W, H, n, ts.idx + 1, 0.1); else fallbackBg(ctx, W, H, brand.color, n);
      ctx.fillStyle = 'rgba(4,8,18,0.42)'; ctx.fillRect(0, 0, W, H); vignette(ctx, W, H, 0.5);
      const figs = s.figures ?? []; const m = figs.length || 1;
      figs.forEach((fg, i) => {
        const fp = prog(t, 0.4 + i * 0.6, 1.8 + i * 0.6); if (fp <= 0) return;
        const x = portrait ? W / 2 : (W / (m + 1)) * (i + 1); const y = portrait ? H * (m === 1 ? 0.5 : 0.38 + i * 0.24) : H * 0.52;
        ctx.save(); ctx.globalAlpha = easeOut(fp * 1.6); ctx.textAlign = 'center';
        const sc = 0.85 + 0.15 * easeOut(fp * 1.5); ctx.translate(x, y); ctx.scale(sc, sc);
        ctx.font = f(800, (portrait ? 118 : 104) * u); glowText(ctx, countUp(fg.value, fp), 0, 0, '#fff', 24);
        ctx.fillStyle = brand.color; ctx.fillRect(-50 * u, 34 * u, 100 * u, 6 * u);
        ctx.font = f(600, 38 * u); spacing(ctx, 2 * u); glowText(ctx, fg.label.toUpperCase(), 0, 96 * u, 'rgba(255,255,255,0.92)', 10); ctx.restore();
      });
      break;
    }
    case 'gallery': case 'flycam': {
      const k = Math.max(1, s.assetIds.length); const slot = ts.dur / k; const i = Math.min(k - 1, Math.floor(t / slot)); const lt = t - i * slot;
      const a = img(i); if (a) cover(ctx, a, W, H, lt / slot, ts.idx + i, 0.16); else fallbackBg(ctx, W, H, brand.color, n);
      const xf = 0.6; if (i < k - 1 && lt > slot - xf) { const b = img(i + 1); if (b) { ctx.save(); ctx.globalAlpha = (lt - (slot - xf)) / xf; cover(ctx, b, W, H, 0, ts.idx + i + 1, 0.16); ctx.restore(); } }
      vignette(ctx, W, H, 0.45);
      if (s.type === 'gallery') chip(ctx, 'PHỐI CẢNH DỰ ÁN', 40 * u, (portrait ? 150 : 50) * u, u, brand.color, easeOut(prog(t, 0.2, 0.8)));
      break;
    }
    case 'plan': {
      ctx.fillStyle = '#f3f0e8'; ctx.fillRect(0, 0, W, H);
      const im = img(); if (im) contain(ctx, im, 40 * u, 140 * u, W - 80 * u, H - 230 * u, 1 + 0.06 * n);
      chip(ctx, 'MẶT BẰNG TỔNG THỂ', 40 * u, (portrait ? 150 : 50) * u, u, brand.color, easeOut(prog(t, 0.2, 0.8)));
      break;
    }
    case 'clip': case 'interview': {
      const v = res.videos.get(s.assetIds[0]);
      if (v) { await seek(v, s.type === 'clip' && v.duration ? t % v.duration : Math.max(0, t - ts.lead)); cover(ctx, v as any, W, H, s.type === 'clip' ? n : 0.5, ts.idx, s.type === 'clip' ? 0.05 : 0); }
      else fallbackBg(ctx, W, H, brand.color, n);
      if (s.type === 'interview' && (p.interview.name || p.interview.title)) {
        const lp = easeOut(prog(t, 0.6, 1.3)) * (1 - easeOut(prog(t, ts.dur - 0.9, ts.dur - 0.3)));
        const x = 48 * u, y = portrait ? H * 0.7 : H - 260 * u; const wName = portrait ? W - 96 * u : W * 0.5;
        ctx.save(); ctx.globalAlpha = lp;
        ctx.font = f(800, 46 * u); const nameW = Math.min(wName, ctx.measureText(p.interview.name.toUpperCase()).width + 60 * u);
        ctx.font = f(500, 32 * u); const titleW = Math.min(wName, ctx.measureText(p.interview.title).width + 60 * u);
        const bw = Math.max(nameW, titleW) * lp;
        ctx.fillStyle = brand.color; ctx.fillRect(x, y, 10 * u, 160 * u);
        ctx.beginPath(); ctx.rect(x + 10 * u, y, bw, 160 * u); ctx.clip();
        ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fillRect(x + 10 * u, y, nameW, 88 * u);
        ctx.fillStyle = hexA(brand.color, 0.95); ctx.fillRect(x + 10 * u, y + 88 * u, titleW, 72 * u);
        ctx.fillStyle = '#0b1020'; ctx.font = f(800, 46 * u); ctx.fillText(p.interview.name.toUpperCase(), x + 40 * u, y + 62 * u);
        ctx.fillStyle = '#fff'; ctx.font = f(500, 32 * u); ctx.fillText(p.interview.title, x + 40 * u, y + 136 * u); ctx.restore();
      }
      break;
    }
    case 'outro': {
      fallbackBg(ctx, W, H, brand.color, n * 0.5);
      const a = easeOut(prog(t, 0.2, 1.1)); ctx.globalAlpha = a;
      const sc = 0.9 + 0.1 * a; ctx.save(); ctx.translate(W / 2, H * 0.42); ctx.scale(sc, sc);
      drawBrandMark(ctx, brand, res.logo, 0, -90 * u, 180 * u, 'center'); ctx.restore();
      ctx.textAlign = 'center'; ctx.globalAlpha = easeOut(prog(t, 0.7, 1.5));
      ctx.font = f(500, 32 * u); spacing(ctx, 4 * u); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillText(brand.tagline.toUpperCase(), W / 2, H * 0.42 + 150 * u); spacing(ctx, 0);
      ctx.globalAlpha = easeOut(prog(t, 1.1, 1.9)); ctx.font = f(800, 54 * u);
      wrap(ctx, p.name, W * 0.84).slice(0, 2).forEach((l, i) => glowText(ctx, l, W / 2, H * 0.42 + 250 * u + i * 66 * u, '#fff', 8));
      if (p.contact) { ctx.globalAlpha = easeOut(prog(t, 1.5, 2.3)); ctx.font = f(600, 36 * u); ctx.fillStyle = brand.color; ctx.fillText(p.contact, W / 2, H * 0.42 + 400 * u); }
      break;
    }
  }
  ctx.restore();
}

function captions(ctx: CanvasRenderingContext2D, rc: RenderCtx, ts: TimedScene, t: number) {
  const txt = ts.scene.narration.trim(); if (!txt || ts.scene.type === 'interview') return;
  const { W, H } = rc; const u = Math.min(W, H) / 1080;
  const chunks = txt.split(/(?<=[.!?…;,])\s+/).flatMap((c) => { const w = c.split(/\s+/); const out: string[] = []; for (let i = 0; i < w.length; i += 12) out.push(w.slice(i, i + 12).join(' ')); return out; });
  const span = Math.max(1, (ts.voiceDur || ts.dur - 0.8)); const t0 = ts.voiceDur ? 0.3 : 0.2; const total = chunks.reduce((a, c) => a + c.length, 0);
  let acc = 0; let cur = '';
  for (const c of chunks) { const s = t0 + (acc / total) * span; acc += c.length; const e = t0 + (acc / total) * span; if (t >= s && t < e + 0.15) { cur = c; break; } }
  if (!cur) return;
  ctx.save(); ctx.font = f(600, 40 * u); ctx.textAlign = 'center';
  const lines = wrap(ctx, cur, W * 0.82); const lh = 54 * u; const y0 = H - (H > W ? 330 : 120) * u - lines.length * lh;
  const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 48 * u;
  rr(ctx, (W - bw) / 2, y0 - 44 * u, bw, lines.length * lh + 30 * u, 14 * u); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fill();
  ctx.fillStyle = '#fff'; lines.forEach((l, i) => ctx.fillText(l, W / 2, y0 + i * lh)); ctx.restore();
}

let scratch: HTMLCanvasElement | null = null;
const XF = 0.5;
export async function drawFrame(ctx: CanvasRenderingContext2D, rc: RenderCtx, T: number) {
  const { W, H, timeline } = rc;
  let i = timeline.findIndex((x) => T < x.start + x.dur); if (i < 0) i = timeline.length - 1;
  const ts = timeline[i]; const t = Math.max(0, T - ts.start);
  ctx.clearRect(0, 0, W, H);
  await drawScene(ctx, rc, ts, t);
  const next = timeline[i + 1];
  if (next && t > ts.dur - XF) {
    if (!scratch || scratch.width !== W || scratch.height !== H) { scratch = document.createElement('canvas'); scratch.width = W; scratch.height = H; }
    const sc = scratch.getContext('2d')!; sc.clearRect(0, 0, W, H); await drawScene(sc, rc, next, 0);
    ctx.save(); ctx.globalAlpha = (t - (ts.dur - XF)) / XF; ctx.drawImage(scratch, 0, 0); ctx.restore();
  }
  if (rc.project.captions) captions(ctx, rc, ts, t);
  if (ts.scene.type !== 'outro') { const u = Math.min(W, H) / 1080; ctx.save(); ctx.globalAlpha = 0.92; drawBrandMark(ctx, rc.brand, rc.res.logo, W - 36 * u, 36 * u, 64 * u, 'right'); ctx.restore(); }
}

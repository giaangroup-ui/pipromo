// Chuẩn bị tài nguyên + dòng thời gian + trộn âm thanh (giọng đọc, phỏng vấn, nhạc nền có ducking).
import type { Project, Brands } from './types';
import { getBlob } from './db';
import { prepareMap } from './tiles';
import type { RenderCtx, Res, TimedScene } from './render';
import { estimateDur, MIN_DUR } from './storyboard';
import { scheduleMusic } from './music';

export const SR = 48000;
export interface Prepared { rc: RenderCtx; voices: Map<string, AudioBuffer>; customVoice?: AudioBuffer; customMusic?: AudioBuffer; clipAudio: Map<string, AudioBuffer>; cleanup: () => void }

async function decode(b: Blob): Promise<AudioBuffer | undefined> {
  try { return await new OfflineAudioContext(2, 1, SR).decodeAudioData(await b.arrayBuffer()); } catch { return undefined; }
}

/** Cắt khoảng lặng đầu/cuối (giọng TTS đôi khi kèm vài giây im lặng). */
export function trimSilence(b: AudioBuffer, thr = 0.012, pad = 0.08): AudioBuffer {
  const chs = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
  const loud = (i: number) => chs.some((c) => Math.abs(c[i]) > thr);
  let s = 0, e = b.length - 1;
  while (s < e && !loud(s)) s++;
  while (e > s && !loud(e)) e--;
  s = Math.max(0, s - Math.round(pad * b.sampleRate)); e = Math.min(b.length - 1, e + Math.round(pad * 2 * b.sampleRate));
  if (e - s < b.sampleRate * 0.2) return b;
  const out = new AudioBuffer({ length: e - s + 1, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
  chs.forEach((c, i) => out.copyToChannel(c.subarray(s, e + 1), i));
  return out;
}

export async function loadFonts() {
  await Promise.all(['400', '500', '600', '700', '800'].map((w) => document.fonts.load(w + ' 40px "Be Vietnam Pro"', 'Tiếng Việt ĐẤT Ở')));
}

export async function prepare(p: Project, brands: Brands, W: number, H: number, status: (s: string, f?: number) => void, opts: { skipMap?: boolean } = {}): Promise<Prepared> {
  status('Đang nạp phông chữ…'); await loadFonts();
  const scenes = p.scenes.filter((s) => s.enabled);
  if (!scenes.length) throw new Error('Chưa có phân cảnh nào. Hãy tạo phân cảnh ở bước Kịch bản.');
  const res: Res = { images: new Map(), videos: new Map() }; const urls: string[] = [];
  const meta = new Map(p.assets.map((a) => [a.id, a]));
  const need = new Set(scenes.flatMap((s) => s.assetIds));
  status('Đang nạp hình ảnh, video…');
  for (const id of need) {
    const m = meta.get(id); const b = await getBlob(id); if (!m || !b) continue;
    if (m.mime.startsWith('image/')) res.images.set(id, await createImageBitmap(b));
    else if (m.mime.startsWith('video/')) {
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; const u = URL.createObjectURL(b); urls.push(u); v.src = u;
      await new Promise<void>((r) => { v.onloadeddata = () => r(); v.onerror = () => r(); setTimeout(r, 8000); });
      res.videos.set(id, v);
    }
  }
  const brand = brands[p.brand];
  if (brand.logoId) { const b = await getBlob(brand.logoId); if (b) try { res.logo = await createImageBitmap(b); } catch { /* bỏ qua */ } }
  if (!opts.skipMap && p.map && p.map.polygon.length >= 3 && scenes.some((s) => s.type === 'map')) {
    status('Đang tải ảnh vệ tinh…', 0);
    try { res.map = await prepareMap(p.map, W, H, (fr) => status('Đang tải ảnh vệ tinh…', fr)); } catch (e) { console.warn(e); }
  }
  status('Đang xử lý âm thanh…');
  const voices = new Map<string, AudioBuffer>(); const clipAudio = new Map<string, AudioBuffer>();
  for (const s of scenes) {
    if (s.ttsId && s.ttsText === s.narration.trim()) { const b = await getBlob(s.ttsId); const ab = b && (await decode(b)); if (ab) voices.set(s.id, trimSilence(ab)); }
    if (s.type === 'interview' && s.assetIds[0]) { const b = await getBlob(s.assetIds[0]); const ab = b && (await decode(b)); if (ab) clipAudio.set(s.id, ab); }
  }
  let customVoice: AudioBuffer | undefined, customMusic: AudioBuffer | undefined;
  if (p.voice.customId) { const b = await getBlob(p.voice.customId); if (b) { const ab = await decode(b); customVoice = ab && trimSilence(ab); } }
  if (p.music.customId) { const b = await getBlob(p.music.customId); if (b) customMusic = await decode(b); }

  const timeline: TimedScene[] = []; let t = 0;
  scenes.forEach((s, idx) => {
    const v = voices.get(s.id); const vid = res.videos.get(s.assetIds[0]);
    const clipDur = vid && isFinite(vid.duration) ? vid.duration : undefined;
    let dur = v ? Math.max(MIN_DUR[s.type] ?? 4, v.duration + 0.9) : estimateDur(s, clipDur);
    let lead = 0;
    if (s.type === 'interview' && clipDur) { lead = v ? v.duration + 0.6 : 0; dur = lead + Math.min(clipDur, 45); }
    timeline.push({ scene: s, start: t, dur, voiceDur: v ? v.duration : 0, idx, lead }); t += dur;
  });
  if (customVoice && !voices.size && customVoice.duration + 1.5 > t) {
    const k = (customVoice.duration + 1.5) / t; let acc = 0;
    for (const ts of timeline) { if (ts.scene.type !== 'interview') ts.dur *= k; ts.start = acc; acc += ts.dur; } t = acc;
  }
  const rc: RenderCtx = { W, H, project: p, brand, res, timeline, total: t };
  return { rc, voices, customVoice, customMusic, clipAudio, cleanup: () => { urls.forEach((u) => URL.revokeObjectURL(u)); res.videos.forEach((v) => { v.removeAttribute('src'); v.load(); }); } };
}

export async function mixAudio(pr: Prepared): Promise<AudioBuffer> {
  const { rc } = pr; const total = rc.total;
  const ctx = new OfflineAudioContext(2, Math.ceil(total * SR), SR);
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2; comp.connect(ctx.destination);
  const vol = rc.project.music.volume;
  const music = ctx.createGain(); music.connect(comp); music.gain.setValueAtTime(vol, 0);
  if (vol > 0) {
    if (pr.customMusic) {
      const src = ctx.createBufferSource(); src.buffer = pr.customMusic; src.loop = true; src.connect(music); src.start(0); src.stop(total);
      music.gain.setValueAtTime(vol, Math.max(0, total - 2.5)); music.gain.linearRampToValueAtTime(0.0001, total);
    } else scheduleMusic(ctx, music, rc.project.music.mood, total);
  }
  const duck = ctx.createGain(); duck.gain.value = 1; // ducking riêng để không đè lên đường cong mở/đóng nhạc
  music.disconnect(); music.connect(duck); duck.connect(comp);
  const voiceBus = ctx.createGain(); voiceBus.gain.value = 1.0; voiceBus.connect(comp);
  for (const ts of rc.timeline) {
    const v = pr.voices.get(ts.scene.id); const ia = pr.clipAudio.get(ts.scene.id);
    if (v) { const s = ctx.createBufferSource(); s.buffer = v; s.connect(voiceBus); s.start(ts.start + 0.3); }
    if (ia) { const s = ctx.createBufferSource(); s.buffer = ia; s.connect(comp); s.start(ts.start + ts.lead, 0, Math.max(0.1, ts.dur - ts.lead)); }
    if (v) duck.gain.setTargetAtTime(0.32, ts.start, 0.15);
    if (ia) duck.gain.setTargetAtTime(0.12, ts.start + ts.lead, 0.15);
    if (v || ia) duck.gain.setTargetAtTime(1, ts.start + ts.dur - 0.2, 0.3);
  }
  if (pr.customVoice) {
    const s = ctx.createBufferSource(); s.buffer = pr.customVoice; s.connect(voiceBus); s.start(0.5);
    duck.gain.setTargetAtTime(0.32, 0.4, 0.2); duck.gain.setTargetAtTime(1, 0.5 + pr.customVoice.duration, 0.4);
  }
  return ctx.startRendering();
}

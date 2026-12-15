// Nhạc nền tự tổng hợp bằng WebAudio (không dùng bản nhạc có bản quyền). Mỗi "tâm trạng" là một bản phối thủ tục.
export interface Mood { id: string; name: string; desc: string; bpm: number; chords: number[][]; beat: boolean; arp: 'none' | 'slow' | 'fast'; bell: boolean }

// Hợp âm theo số MIDI.
export const MOODS: Mood[] = [
  { id: 'luxury', name: 'Sang trọng', desc: 'Pad ấm, chuông nhẹ', bpm: 72, chords: [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 50, 55, 59, 62], [45, 52, 57, 61, 64]], beat: false, arp: 'slow', bell: true },
  { id: 'corporate', name: 'Năng động', desc: 'Nhịp doanh nghiệp, tươi sáng', bpm: 112, chords: [[48, 55, 60, 64, 67], [43, 50, 55, 59, 62], [45, 52, 57, 60, 64], [41, 48, 53, 57, 60]], beat: true, arp: 'fast', bell: false },
  { id: 'inspire', name: 'Truyền cảm hứng', desc: 'Hào hùng, mở rộng', bpm: 90, chords: [[45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [48, 55, 60, 64, 67], [43, 50, 55, 59, 62]], beat: true, arp: 'slow', bell: true },
  { id: 'calm', name: 'Nhẹ nhàng', desc: 'Không gian, thư thái', bpm: 60, chords: [[52, 59, 64, 66, 71], [48, 55, 60, 64, 67], [45, 52, 57, 59, 64], [47, 54, 59, 62, 66]], beat: false, arp: 'none', bell: true },
];

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

function impulse(ctx: BaseAudioContext, sec: number) {
  const len = Math.floor(ctx.sampleRate * sec); const b = ctx.createBuffer(2, len, ctx.sampleRate); const r = rng(7);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / len, 3); }
  return b;
}

/** Lập lịch toàn bộ bản nhạc vào ctx, nối tới dest. Trả về thời lượng. */
export function scheduleMusic(ctx: BaseAudioContext, dest: AudioNode, moodId: string, duration: number, t0 = 0) {
  const mood = MOODS.find((m) => m.id === moodId) ?? MOODS[0];
  const beat = 60 / mood.bpm; const bar = beat * 4;
  const master = ctx.createGain(); master.gain.value = 0.5; master.connect(dest);
  const verb = ctx.createConvolver(); verb.buffer = impulse(ctx, 3.2);
  const wet = ctx.createGain(); wet.gain.value = 0.35; verb.connect(wet); wet.connect(master);
  const bus = ctx.createGain(); bus.connect(master); bus.connect(verb);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); { const d = noise.getChannelData(0); const r = rng(3); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; }
  const end = t0 + duration;

  const env = (g: GainNode, t: number, a: number, peak: number, dur: number, rel: number) => {
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, dur - rel)); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  };
  const pad = (notes: number[], t: number, dur: number) => {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1100; f.Q.value = 0.4;
    const g = ctx.createGain(); env(g, t, Math.min(1.6, dur / 3), 0.05, dur + 0.8, 1.2); f.connect(g); g.connect(bus);
    for (const n of notes) for (const det of [-7, 6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(n); o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur + 0.9); }
  };
  const pluck = (n: number, t: number, vol: number, len = 0.6) => {
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(n);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + len + 0.05);
  };
  const bell = (n: number, t: number) => {
    for (const [mul, v] of [[1, 0.05], [2.76, 0.015], [5.4, 0.006]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(n) * mul;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4 / mul);
      o.connect(g); g.connect(bus); o.start(t); o.stop(t + 2.6);
    }
  };
  const kick = (t: number) => {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.4);
  };
  const hat = (t: number, v = 0.05) => {
    const s = ctx.createBufferSource(); s.buffer = noise; const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 0.5); s.stop(t + 0.08);
  };
  const bass = (n: number, t: number, dur: number) => {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(n - 12);
    const g = ctx.createGain(); env(g, t, 0.02, 0.18, dur, 0.1); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  };

  const r = rng(11);
  let barIdx = 0;
  for (let t = t0; t < end; t += bar, barIdx++) {
    const ch = mood.chords[barIdx % mood.chords.length];
    const intro = barIdx < 2;
    pad(ch.slice(1), t, bar);
    if (!intro || !mood.beat) bass(ch[0], t, bar * 0.95);
    if (mood.arp !== 'none' && !(intro && mood.beat)) {
      const step = mood.arp === 'fast' ? beat / 2 : beat;
      const seq = [ch[2], ch[3], ch[4], ch[3] + 12, ch[4], ch[3]];
      for (let i = 0, tt = t; tt < t + bar - 0.01; tt += step, i++) if (tt < end) pluck(seq[i % seq.length] + 12, tt, mood.arp === 'fast' ? 0.07 : 0.06, mood.arp === 'fast' ? 0.4 : 1.1);
    }
    if (mood.bell && barIdx % 2 === 1) bell(ch[2 + Math.floor(r() * 3)] + 24, t + beat * (r() < 0.5 ? 0 : 2));
    if (mood.beat && !intro) for (let b = 0; b < 4; b++) {
      const tb = t + b * beat; if (tb >= end) break;
      if (b % 2 === 0) kick(tb);
      hat(tb + beat / 2, 0.04);
      if (mood.bpm > 100) hat(tb, 0.02);
    }
  }
  // Mở/đóng nhạc mềm.
  master.gain.setValueAtTime(0.0001, t0); master.gain.linearRampToValueAtTime(0.5, t0 + 1.5);
  master.gain.setValueAtTime(0.5, Math.max(t0 + 1.6, end - 2.5)); master.gain.linearRampToValueAtTime(0.0001, end);
}

/** Dựng nhanh một đoạn nhạc để nghe thử. */
export async function renderMusic(moodId: string, duration: number, sampleRate = 44100): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  scheduleMusic(ctx, ctx.destination, moodId, duration);
  return ctx.startRendering();
}

// Xuất MP4 hoàn toàn trên trình duyệt: Canvas -> WebCodecs (H.264 + AAC/Opus) -> mp4-muxer.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { drawFrame } from './render';
import type { Prepared } from './prepare';
import { SR } from './prepare';

export const FPS = 30;

export function webCodecsOk() { return typeof (window as any).VideoEncoder === 'function' && typeof (window as any).AudioEncoder === 'function'; }

export async function pickVideoCodec(W: number, H: number): Promise<string | null> {
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.640032', 'avc1.42003e']) {
    try { if ((await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate: 10e6, framerate: FPS })).supported) return codec; } catch { /* thử tiếp */ }
  }
  return null;
}
export async function pickAudioCodec(): Promise<'aac' | 'opus' | null> {
  const ok = async (codec: string) => { try { return !!(await AudioEncoder.isConfigSupported({ codec, sampleRate: SR, numberOfChannels: 2, bitrate: 192000 })).supported; } catch { return false; } };
  if (await ok('mp4a.40.2')) return 'aac';
  if (await ok('opus')) return 'opus';
  return null;
}

export interface ExportResult { blob: Blob; audioCodec: 'aac' | 'opus' | 'none'; videoCodec: string; duration: number; seconds: number }

export async function exportMp4(pr: Prepared, audio: AudioBuffer | null, onProgress: (f: number, msg: string) => void, signal?: AbortSignal): Promise<ExportResult> {
  const t0 = performance.now();
  const { rc } = pr; const { W, H } = rc;
  const vcodec = await pickVideoCodec(W, H); if (!vcodec) throw new Error('Trình duyệt không hỗ trợ mã hoá H.264. Hãy dùng Chrome/Edge bản mới.');
  const acodec = audio ? await pickAudioCodec() : null;
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: W, height: H, frameRate: FPS },
    audio: acodec ? { codec: acodec, sampleRate: SR, numberOfChannels: 2 } : undefined,
    fastStart: 'in-memory', firstTimestampBehavior: 'offset',
  });
  let err: unknown = null;

  // Âm thanh trước (nhanh)
  if (audio && acodec) {
    onProgress(0, 'Đang mã hoá âm thanh…');
    const ae = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (err = e) });
    ae.configure({ codec: acodec === 'aac' ? 'mp4a.40.2' : 'opus', sampleRate: SR, numberOfChannels: 2, bitrate: 192000 });
    const N = 4800; const L = audio.getChannelData(0), R = audio.numberOfChannels > 1 ? audio.getChannelData(1) : L;
    for (let i = 0; i < audio.length; i += N) {
      const n = Math.min(N, audio.length - i); const buf = new Float32Array(n * 2); buf.set(L.subarray(i, i + n), 0); buf.set(R.subarray(i, i + n), n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / SR) * 1e6), data: buf });
      ae.encode(ad); ad.close();
    }
    await ae.flush(); ae.close();
  }
  if (err) throw err;

  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: false })!;
  const ve = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (err = e) });
  ve.configure({ codec: vcodec, width: W, height: H, bitrate: W * H > 2e6 ? 10e6 : 8e6, framerate: FPS, avc: { format: 'avc' }, latencyMode: 'quality' });
  const frames = Math.ceil(rc.total * FPS);
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) { ve.close(); throw new Error('Đã huỷ xuất video'); }
    if (err) throw err;
    await drawFrame(ctx, rc, i / FPS);
    const vf = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    ve.encode(vf, { keyFrame: i % (FPS * 2) === 0 }); vf.close();
    while (ve.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
    if (i % 10 === 0) { onProgress(i / frames, 'Đang dựng khung hình ' + i + '/' + frames); await new Promise((r) => setTimeout(r, 0)); }
  }
  await ve.flush(); ve.close();
  if (err) throw err;
  muxer.finalize();
  onProgress(1, 'Hoàn tất');
  const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
  return { blob, audioCodec: acodec ?? 'none', videoCodec: vcodec, duration: rc.total, seconds: (performance.now() - t0) / 1000 };
}

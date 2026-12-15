// Gọi hàm AI phía máy chủ (Supabase Edge Function "pipromo-ai"). Không có khoá nào ở trình duyệt.
export const DEFAULT_AI = 'https://fkccxzworbmxonqtqnnl.supabase.co/functions/v1/pipromo-ai';

export function aiEndpoint(): string {
  const q = new URLSearchParams(location.search).get('ai');
  if (q) localStorage.setItem('pipromo.ai', q);
  return localStorage.getItem('pipromo.ai') || DEFAULT_AI;
}

export type AiStatus = 'checking' | 'ready' | 'offline';
export async function pingAi(): Promise<AiStatus> {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(aiEndpoint(), { signal: ctl.signal }); clearTimeout(t);
    if (!r.ok) return 'offline';
    const j = await r.json();
    return j?.app === 'pipromo' && j.ready ? 'ready' : 'offline';
  } catch { return 'offline'; }
}

async function post(body: unknown, tries = 3): Promise<any> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    const r = await fetch(aiEndpoint(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    last = new Error(j.error || 'Lỗi AI ' + r.status);
    if (r.status !== 429 && r.status < 500) break;
    await new Promise((res) => setTimeout(res, 2500 * (i + 1)));
  }
  throw last;
}

export async function aiScript(project: unknown, scenes: { id: string; type: string; title: string; info: string; seconds: number }[], tone?: string): Promise<{ id: string; narration: string }[]> {
  const j = await post({ action: 'script', project, scenes, tone });
  return j.scenes ?? [];
}

export async function aiTts(text: string, voice: string, style?: string): Promise<Blob> {
  const j = await post({ action: 'tts', text, voice, style });
  const bin = atob(j.audio); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: 'audio/wav' });
}

export const VOICES: [string, string][] = [
  ['Charon', 'Nam – trầm, thời sự'], ['Orus', 'Nam – chắc, rõ'], ['Iapetus', 'Nam – ấm'], ['Fenrir', 'Nam – sôi nổi'],
  ['Kore', 'Nữ – chuẩn, rõ'], ['Aoede', 'Nữ – nhẹ nhàng'], ['Leda', 'Nữ – trẻ trung'], ['Despina', 'Nữ – mềm mại'],
];

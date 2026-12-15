// PiPromo — hàm AI phía máy chủ (Supabase Edge Function "pipromo-ai").
// - action "script": Gemini viết kịch bản thuyết minh tiếng Việt theo từng phân cảnh (JSON).
// - action "tts": Gemini TTS đọc tiếng Việt, trả về WAV (base64).
// - GET: kiểm tra tình trạng.
// Khoá GEMINI_API_KEY chỉ đọc từ secret phía máy chủ, không bao giờ gửi về trình duyệt.
// Viết không phụ thuộc Deno để chạy được cả bằng Node (scripts/dev-ai-server.mjs) khi kiểm thử.

const env = (k: string): string => {
  const g = globalThis as any;
  return (g.Deno?.env?.get?.(k) ?? g.process?.env?.[k] ?? '') as string;
};

const ALLOWED = [/^https:\/\/giaangroup-ui\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
const extraOrigins = () => env('PIPROMO_ALLOWED_ORIGINS').split(',').map((s) => s.trim()).filter(Boolean);
const originOk = (o: string) => !!o && (ALLOWED.some((r) => r.test(o)) || extraOrigins().includes(o));

function cors(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': originOk(origin) ? origin : 'https://giaangroup-ui.github.io',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

// Giới hạn lượt dùng thô (theo IP, trong bộ nhớ của từng phiên chạy hàm).
const LIMITS: Record<string, number> = { script: 20, tts: 120 };
const GLOBAL_LIMIT = 400;
const hits = new Map<string, number[]>();
function allow(key: string, max: number): boolean {
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < 3600_000);
  if (arr.length >= max) { hits.set(key, arr); return false; }
  arr.push(now); hits.set(key, arr);
  return true;
}

const clip = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

const TEXT_MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3-flash-preview', 'gemini-flash-latest'];
const TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
const VOICES = ['Charon', 'Kore', 'Puck', 'Aoede', 'Orus', 'Fenrir', 'Leda', 'Zephyr', 'Iapetus', 'Algieba', 'Despina', 'Sulafat'];

const SCENE_HINT: Record<string, string> = {
  intro: 'Mở đầu, giới thiệu dự án và vị trí, gây ấn tượng',
  map: 'Bản đồ vệ tinh khoanh lô đất: nói vị trí, diện tích, các mặt giáp ranh',
  figures: 'Nêu các con số nổi bật đang hiện trên màn hình',
  gallery: 'Phối cảnh công trình: kiến trúc, tiện ích, giá trị',
  flycam: 'Hình ảnh flycam khu đất và xung quanh',
  plan: 'Mặt bằng tổng thể: bố cục, công năng',
  clip: 'Đoạn video thực tế',
  interview: 'Dẫn vào lời phỏng vấn (câu ngắn, giới thiệu người được phỏng vấn)',
  outro: 'Kết: thông điệp, kêu gọi liên hệ/quan tâm',
};

async function gemini(model: string, body: unknown): Promise<Response> {
  return await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
    method: 'POST',
    headers: { 'x-goog-api-key': env('GEMINI_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function withModels(models: string[], body: unknown): Promise<{ data: any; model: string } | { error: string; status: number }> {
  let last = { error: 'Không gọi được Gemini', status: 502 };
  for (const m of models) {
    try {
      const r = await gemini(m, body);
      if (r.ok) return { data: await r.json(), model: m };
      const t = await r.text();
      last = { error: 'Gemini ' + r.status + ': ' + t.slice(0, 200), status: r.status === 429 ? 429 : 502 };
      if (![400, 404, 429, 500, 503].includes(r.status)) break;
    } catch (e) {
      last = { error: 'Lỗi mạng: ' + String(e).slice(0, 120), status: 502 };
    }
  }
  return last;
}

async function doScript(b: any) {
  const p = b.project ?? {};
  const scenes = (Array.isArray(b.scenes) ? b.scenes : []).slice(0, 16).map((s: any) => ({
    id: clip(s.id, 40), type: clip(s.type, 20), title: clip(s.title, 80), info: clip(s.info, 300), seconds: Math.max(3, Math.min(40, Number(s.seconds) || 8)),
  })).filter((s: any) => s.id);
  if (!scenes.length) return { status: 400, body: { error: 'Chưa có phân cảnh' } };
  const figures = (Array.isArray(p.figures) ? p.figures : []).slice(0, 12).map((f: any) => clip(f.label, 60) + ': ' + clip(f.value, 40)).join('; ');
  const sides = p.sides ?? {};
  const sideTxt = [['Bắc', sides.north], ['Nam', sides.south], ['Đông', sides.east], ['Tây', sides.west]].filter((x) => clip(x[1], 2)).map((x) => 'phía ' + x[0] + ' giáp ' + clip(x[1], 80)).join('; ');
  const tone = clip(b.tone, 60) || 'phóng sự truyền hình trang trọng, truyền cảm';
  const system = 'Bạn là biên tập viên kịch bản phóng sự bất động sản/kiến trúc của đài truyền hình Việt Nam. Viết lời thuyết minh tiếng Việt chuẩn, tự nhiên, giàu hình ảnh, câu ngắn dễ đọc to. '
    + 'Tuyệt đối không bịa thêm con số, tên riêng, giải thưởng, giá bán hay cam kết pháp lý không có trong dữ liệu. Viết đơn vị bằng chữ khi đọc (ví dụ "mét vuông" thay cho m²). '
    + 'Mỗi phân cảnh có thời lượng gợi ý; độ dài lời đọc khoảng 2,4 từ mỗi giây của phân cảnh và KHÔNG vượt số từ tối đa ghi kèm (video ngắn cho mạng xã hội). Không dùng markdown, không ghi chú đạo diễn.';
  const user = 'Dữ liệu dự án:\n- Tên: ' + clip(p.name, 120) + '\n- Vị trí: ' + clip(p.location, 160) + '\n- Diện tích: ' + clip(p.area, 40)
    + '\n- Số liệu: ' + (figures || '(không có)') + '\n- Giáp ranh: ' + (sideTxt || '(không có)') + '\n- Mô tả thêm: ' + (clip(p.description, 800) || '(không có)')
    + (p.interviewName ? '\n- Người phỏng vấn: ' + clip(p.interviewName, 60) + ', ' + clip(p.interviewTitle, 80) : '')
    + '\nGiọng văn: ' + tone + '\n\nCác phân cảnh (giữ nguyên id):\n'
    + scenes.map((s: any, i: number) => (i + 1) + '. id=' + s.id + ' | loại=' + s.type + ' (' + (SCENE_HINT[s.type] ?? '') + ') | tiêu đề: ' + s.title + ' | thông tin: ' + s.info + ' | khoảng ' + s.seconds + ' giây, tối đa ' + Math.max(8, Math.round(s.seconds * 2.4)) + ' từ').join('\n')
    + '\n\nTrả về JSON: {"scenes":[{"id":"...","narration":"..."}]} đúng thứ tự, đủ mọi id.';
  const res = await withModels(TEXT_MODELS, {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: {
      temperature: 0.8, maxOutputTokens: 4000, responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { scenes: { type: 'ARRAY', items: { type: 'OBJECT', properties: { id: { type: 'STRING' }, narration: { type: 'STRING' } }, required: ['id', 'narration'] } } }, required: ['scenes'] },
    },
  });
  if ('error' in res) return { status: res.status, body: { error: res.error } };
  const text = (res.data?.candidates?.[0]?.content?.parts ?? []).map((x: any) => x.text ?? '').join('');
  let parsed: any;
  try { parsed = JSON.parse(text); } catch { return { status: 502, body: { error: 'AI trả về sai định dạng' } }; }
  const out = (parsed.scenes ?? []).map((s: any) => ({ id: clip(s.id, 40), narration: String(s.narration ?? '').trim().slice(0, 1200) }));
  return { status: 200, body: { scenes: out, model: res.model } };
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function bytesToB64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
function pcmToWav(pcm: Uint8Array, rate: number): Uint8Array {
  const out = new Uint8Array(44 + pcm.length); const v = new DataView(out.buffer);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

async function doTts(b: any) {
  const text = clip(b.text, 700);
  if (!text) return { status: 400, body: { error: 'Chưa có nội dung đọc' } };
  const voice = VOICES.includes(String(b.voice)) ? String(b.voice) : 'Charon';
  const style = clip(b.style, 160) || 'Đọc bằng giọng thuyết minh phóng sự truyền hình tiếng Việt, rõ ràng, truyền cảm, tốc độ vừa phải';
  const res = await withModels(TTS_MODELS, {
    contents: [{ parts: [{ text: style + ': ' + text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
  });
  if ('error' in res) return { status: res.status, body: { error: res.error } };
  const part = (res.data?.candidates?.[0]?.content?.parts ?? []).find((x: any) => x.inlineData);
  if (!part) return { status: 502, body: { error: 'AI không trả về âm thanh' } };
  const mime = String(part.inlineData.mimeType || '');
  let bytes = b64ToBytes(part.inlineData.data);
  const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  if (!isRiff) {
    const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
    bytes = pcmToWav(bytes, rate);
  }
  return { status: 200, body: { audio: bytesToB64(bytes), mime: 'audio/wav', model: res.model, voice } };
}

export async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get('origin') ?? '';
  const h = cors(origin);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'Content-Type': 'application/json; charset=utf-8' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method === 'GET') return json({ ok: true, app: 'pipromo', ready: !!env('GEMINI_API_KEY') });
  if (req.method !== 'POST') return json({ error: 'Phương thức không hỗ trợ' }, 405);
  if (!originOk(origin)) return json({ error: 'Nguồn gọi không được phép' }, 403);
  if (!env('GEMINI_API_KEY')) return json({ error: 'Máy chủ chưa cấu hình GEMINI_API_KEY' }, 500);
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > 40_000) return json({ error: 'Dữ liệu gửi lên quá lớn' }, 413);
  let b: any;
  try { const t = await req.text(); if (t.length > 40_000) return json({ error: 'Dữ liệu gửi lên quá lớn' }, 413); b = JSON.parse(t); } catch { return json({ error: 'JSON không hợp lệ' }, 400); }
  const action = String(b?.action ?? '');
  if (!(action in LIMITS)) return json({ error: 'Thao tác không hợp lệ' }, 400);
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  if (!allow(action + ':' + ip, LIMITS[action]) || !allow('global', GLOBAL_LIMIT)) return json({ error: 'Đã vượt giới hạn lượt dùng, vui lòng thử lại sau ít phút' }, 429);
  const r = action === 'script' ? await doScript(b) : await doTts(b);
  return json(r.body, r.status);
}

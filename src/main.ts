import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import '@fontsource/be-vietnam-pro/800.css';
import './styles.css';
import type { Project, Brands, AssetKind, AssetMeta, Aspect, BrandId } from './types';
import { emptyProject } from './types';
import * as db from './db';
import { buildScenes, estimateDur, sceneInfo, words } from './storyboard';
import { aiScript, aiTts, pingAi, AiStatus, VOICES, aiEndpoint } from './ai';
import { MOODS, renderMusic } from './music';
import { prepare, mixAudio, Prepared } from './prepare';
import { drawFrame, drawBrandMark } from './render';
import { exportMp4, webCodecsOk, pickAudioCodec, pickVideoCodec, ExportResult } from './export';
import { createDemo } from './demo';
import type { MapEditor } from './map-editor';
import { initPwa } from './pwa';

// ——— Tiện ích DOM ———
type Attrs = Record<string, any>;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v; else if (k === 'style') el.setAttribute('style', v);
    else if (k in el && k !== 'list') (el as any)[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids) if (c != null && c !== false) el.append(c as any);
  return el;
}
const $ = (s: string) => document.querySelector(s) as HTMLElement;
function toast(msg: string, kind: 'ok' | 'err' | 'info' = 'info') {
  const t = h('div', { class: 'toast ' + kind, role: 'status' }, msg); $('#toasts').append(t); setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'err' ? 6000 : 3200);
}
const field = (label: string, input: HTMLElement, hint?: string) => h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('small', {}, hint) : null);
const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'du-an';

// ——— Trạng thái ———
let P: Project = emptyProject();
let brands: Brands;
let step = 0;
let aiStatus: AiStatus = 'checking';
let mapEd: MapEditor | null = null;
const thumbs = new Map<string, string>();
let saveTimer = 0;
function save() { clearTimeout(saveTimer); saveTimer = window.setTimeout(() => db.saveProject(P), 400); }
async function thumb(id: string) { if (!thumbs.has(id)) { const b = await db.getBlob(id); if (b) thumbs.set(id, URL.createObjectURL(b)); } return thumbs.get(id) ?? ''; }
function applyBrand() { document.documentElement.style.setProperty('--accent', brands[P.brand].color); }

const STEPS = ['Thông tin', 'Hình ảnh', 'Bản đồ', 'Kịch bản', 'Âm thanh', 'Xuất video'];

// ——— Khung ứng dụng ———
function shell() {
  const app = $('#app'); app.innerHTML = '';
  const brandSw = h('div', { class: 'seg', role: 'group', 'aria-label': 'Thương hiệu' },
    ...(['GA', 'HP'] as BrandId[]).map((b) => h('button', { class: P.brand === b ? 'on' : '', 'data-brand': b, onclick: () => { P.brand = b; save(); applyBrand(); shell(); } }, brands[b].name)));
  app.append(
    h('header', { class: 'top' },
      h('div', { class: 'logo' }, h('span', { class: 'mark' }, 'P'), h('div', {}, h('b', {}, 'PiPromo'), h('small', {}, 'Video quảng bá dự án'))),
      h('div', { class: 'top-actions' }, brandSw,
        h('button', { class: 'btn ghost sm', id: 'btn-install', hidden: true }, '⤓ Cài app'),
        h('button', { class: 'btn ghost sm', onclick: openProjects, 'aria-label': 'Danh sách dự án' }, '☰ Dự án'))),
    h('nav', { class: 'steps' }, ...STEPS.map((s, i) => h('button', { class: 'step' + (i === step ? ' on' : ''), onclick: () => go(i) }, h('i', {}, String(i + 1)), s))),
    h('main', { id: 'view' }),
    h('footer', { class: 'nav-foot' },
      h('button', { class: 'btn ghost', disabled: step === 0, onclick: () => go(step - 1) }, '← Trước'),
      h('span', { class: 'proj-name' }, P.name || 'Dự án chưa đặt tên'),
      h('button', { class: 'btn', disabled: step === STEPS.length - 1, onclick: () => go(step + 1) }, 'Tiếp →')),
  );
  initInstallButton();
  const hd = app.querySelector('.top') as HTMLElement; const setH = () => document.documentElement.style.setProperty('--hdr', hd.offsetHeight + 'px'); setH(); new ResizeObserver(setH).observe(hd);
  render();
}
function go(i: number) { step = Math.max(0, Math.min(STEPS.length - 1, i)); shell(); window.scrollTo({ top: 0 }); }
function render() {
  mapEd?.destroy(); mapEd = null;
  const v = $('#view'); v.innerHTML = '';
  [viewInfo, viewMedia, viewMap, viewScript, viewSound, viewExport][step](v);
}

// ——— Bước 1: Thông tin ———
function viewInfo(v: HTMLElement) {
  const inp = (key: 'name' | 'location' | 'area' | 'contact', ph: string) => h('input', { value: P[key], placeholder: ph, oninput: (e: any) => { P[key] = e.target.value; save(); if (key === 'name') $('.proj-name').textContent = P.name || 'Dự án chưa đặt tên'; } });
  const figs = h('div', { class: 'list' });
  const drawFigs = () => {
    figs.innerHTML = '';
    P.figures.forEach((f, i) => figs.append(h('div', { class: 'row' },
      h('input', { value: f.label, placeholder: 'Nhãn (vd: Dân số)', 'aria-label': 'Nhãn số liệu', oninput: (e: any) => { f.label = e.target.value; save(); } }),
      h('input', { value: f.value, placeholder: 'Giá trị (vd: 61.000 người)', 'aria-label': 'Giá trị', oninput: (e: any) => { f.value = e.target.value; save(); } }),
      h('button', { class: 'icon', title: 'Xoá', 'aria-label': 'Xoá số liệu', onclick: () => { P.figures.splice(i, 1); save(); drawFigs(); } }, '✕'))));
  };
  drawFigs();
  const side = (k: keyof Project['sides'], label: string) => field(label, h('input', { value: P.sides[k], placeholder: 'Tên đường / công trình giáp ranh', oninput: (e: any) => { P.sides[k] = e.target.value; save(); } }));
  v.append(
    h('section', { class: 'card' }, h('h2', {}, 'Thông tin dự án'),
      field('Tên dự án', inp('name', 'vd: Khách sạn 4-5 sao trung tâm')),
      field('Vị trí', inp('location', 'vd: Phường Cẩm Thành, TP. Quảng Ngãi')),
      h('div', { class: 'grid2' }, field('Diện tích', inp('area', 'vd: 2.488 m²')), field('Liên hệ (cuối video)', inp('contact', 'vd: Hotline 09xx…'))),
      field('Mô tả thêm cho AI viết kịch bản', h('textarea', { rows: 3, maxLength: 800, value: P.description, placeholder: 'Điểm nổi bật, định hướng, tiện ích… (không bắt buộc)', oninput: (e: any) => { P.description = e.target.value; save(); } }))),
    h('section', { class: 'card' }, h('h2', {}, 'Số liệu nổi bật'), h('p', { class: 'muted' }, 'Hiện thành chữ số động trong video, số sẽ chạy từ 0 lên.'), figs,
      h('button', { class: 'btn ghost', onclick: () => { P.figures.push({ label: '', value: '' }); save(); drawFigs(); } }, '+ Thêm số liệu')),
    h('section', { class: 'card' }, h('h2', {}, 'Giáp ranh'), h('div', { class: 'grid2' }, side('north', 'Phía Bắc'), side('south', 'Phía Nam'), side('east', 'Phía Đông'), side('west', 'Phía Tây'))),
    h('section', { class: 'card' }, h('h2', {}, 'Phỏng vấn (không bắt buộc)'), h('p', { class: 'muted' }, 'Tải clip phỏng vấn ở bước Hình ảnh. Tên và chức danh hiện ở dải chữ (lower-third).'),
      h('div', { class: 'grid2' },
        field('Họ tên', h('input', { value: P.interview.name, placeholder: 'vd: Ông Nguyễn Văn A', oninput: (e: any) => { P.interview.name = e.target.value; save(); } })),
        field('Chức danh', h('input', { value: P.interview.title, placeholder: 'vd: Giám đốc Sở …', oninput: (e: any) => { P.interview.title = e.target.value; save(); } })))),
  );
}

// ——— Bước 2: Hình ảnh ———
const KINDS: [AssetKind, string, string, string][] = [
  ['flycam', 'Ảnh flycam', 'image/*', 'Ảnh chụp từ trên cao khu đất. Ảnh đầu tiên dùng cho cảnh mở đầu.'],
  ['render', 'Ảnh phối cảnh (render)', 'image/*', 'Phối cảnh kiến trúc, nội thất, tiện ích.'],
  ['plan', 'Mặt bằng', 'image/*', 'Mặt bằng tổng thể / quy hoạch.'],
  ['clip', 'Video clip ngắn', 'video/*', 'Clip flycam/thi công (âm thanh clip sẽ tắt).'],
  ['interview', 'Clip phỏng vấn', 'video/*', 'Có tiếng. Tên/chức danh nhập ở bước Thông tin.'],
];
async function importFile(file: File, kind: AssetKind): Promise<AssetMeta | null> {
  const id = db.uid();
  if (file.type.startsWith('image/')) {
    const bmp = await createImageBitmap(file); const max = 2560; const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const png = kind === 'logo' || (kind === 'plan' && file.type === 'image/png');
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), png ? 'image/png' : 'image/jpeg', 0.9));
    await db.putBlob(id, blob); return { id, kind, name: file.name, mime: blob.type, w: c.width, h: c.height };
  }
  if (file.type.startsWith('video/') || file.type.startsWith('audio/')) {
    if (file.size > 400 * 1024 * 1024) { toast('Tệp quá lớn (>400 MB): ' + file.name, 'err'); return null; }
    const url = URL.createObjectURL(file); const el = document.createElement(file.type.startsWith('video/') ? 'video' : 'audio'); el.preload = 'metadata'; el.src = url;
    const duration = await new Promise<number>((r) => { el.onloadedmetadata = () => r(el.duration); el.onerror = () => r(0); setTimeout(() => r(0), 8000); });
    URL.revokeObjectURL(url);
    await db.putBlob(id, file); return { id, kind, name: file.name, mime: file.type, duration };
  }
  toast('Không hỗ trợ tệp: ' + file.name, 'err'); return null;
}
function viewMedia(v: HTMLElement) {
  for (const [kind, label, accept, hint] of KINDS) {
    const grid = h('div', { class: 'thumbs' });
    const draw = async () => {
      grid.innerHTML = '';
      for (const a of P.assets.filter((x) => x.kind === kind)) {
        const src = await thumb(a.id);
        const media = a.mime.startsWith('video/') ? h('video', { src, muted: true, playsInline: true, preload: 'metadata' }) : h('img', { src, alt: a.name, loading: 'lazy' });
        grid.append(h('figure', {}, media, h('figcaption', {}, a.duration ? Math.round(a.duration) + ' giây' : a.name),
          h('button', { class: 'icon del', 'aria-label': 'Xoá ' + a.name, onclick: async () => { P.assets = P.assets.filter((x) => x.id !== a.id); await db.delBlob(a.id); save(); draw(); } }, '✕')));
      }
    };
    const input = h('input', { type: 'file', accept, multiple: kind !== 'interview', class: 'hidden-file', 'data-kind': kind, onchange: async (e: any) => {
      const files: File[] = [...e.target.files]; e.target.value = '';
      if (kind === 'interview') { for (const a of P.assets.filter((x) => x.kind === 'interview')) await db.delBlob(a.id); P.assets = P.assets.filter((x) => x.kind !== 'interview'); }
      for (const f of files) { const m = await importFile(f, kind); if (m) P.assets.push(m); }
      save(); draw(); toast('Đã thêm ' + files.length + ' tệp', 'ok');
    } });
    v.append(h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, label), h('label', { class: 'btn ghost sm' }, '+ Tải lên', input)), h('p', { class: 'muted' }, hint), grid));
    draw();
  }
  v.append(h('section', { class: 'card soon' }, h('h2', {}, 'Tạo cảnh động từ ảnh phối cảnh bằng AI'), h('p', { class: 'muted' }, 'Biến ảnh render tĩnh thành đoạn video chuyển động. Tính phí theo lượt nên chưa bật.'), h('button', { class: 'btn', disabled: true }, 'Sắp có')));
}

// ——— Bước 3: Bản đồ ———
function viewMap(v: HTMLElement) {
  const box = h('div', { class: 'map', id: 'map' });
  const results = h('div', { class: 'results' });
  const q = h('input', { type: 'search', placeholder: 'Tìm địa chỉ hoặc nhập toạ độ "15.12, 108.80"', value: '', 'aria-label': 'Tìm vị trí' });
  const doSearch = async () => {
    if (!q.value.trim()) return; results.innerHTML = '<div class="muted">Đang tìm…</div>';
    try {
      const { searchPlace } = await import('./map-editor'); const list = await searchPlace(q.value);
      results.innerHTML = ''; if (!list.length) results.append(h('div', { class: 'muted' }, 'Không thấy kết quả.'));
      for (const pl of list) results.append(h('button', { class: 'result', onclick: () => { mapEd?.flyTo(pl.lat, pl.lng); results.innerHTML = ''; } }, pl.name));
    } catch (e: any) { results.innerHTML = ''; toast(e.message, 'err'); }
  };
  const area = h('div', { class: 'muted area-calc' });
  const updArea = async () => {
    const { polygonArea } = await import('./map-editor');
    const a = P.map && P.map.polygon.length >= 3 ? polygonArea(P.map.polygon) : 0; area.innerHTML = '';
    if (a) area.append('Diện tích đo trên bản đồ ≈ ' + Math.round(a).toLocaleString('vi-VN') + ' m² ', h('button', { class: 'btn ghost sm', onclick: () => { P.area = Math.round(a).toLocaleString('vi-VN') + ' m²'; save(); toast('Đã cập nhật diện tích: ' + P.area, 'ok'); } }, 'Dùng số này'));
    else area.append('Chưa có ranh lô đất. Bấm biểu tượng đa giác ở góc trái bản đồ rồi chạm lần lượt các góc lô, chạm lại điểm đầu để khép kín.');
  };
  v.append(h('section', { class: 'card' }, h('h2', {}, 'Vị trí & ranh lô đất'),
    h('form', { class: 'search', onsubmit: (e: Event) => { e.preventDefault(); doSearch(); } }, q, h('button', { class: 'btn', type: 'submit' }, 'Tìm')), results, box, area,
    h('p', { class: 'muted small' }, 'Tên giáp ranh nhập ở bước Thông tin sẽ hiện thành mũi tên trong video. Tìm kiếm địa chỉ: © OpenStreetMap Nominatim. Ảnh vệ tinh: © Esri.')));
  import('./map-editor').then(({ mountMap }) => { if (!document.body.contains(box)) return; mapEd = mountMap(box, P, () => { save(); updArea(); }); updArea(); });
}

// ——— Bước 4: Kịch bản & giọng đọc ———
function aiBadge() {
  const txt = aiStatus === 'ready' ? 'AI sẵn sàng' : aiStatus === 'checking' ? 'Đang kiểm tra AI…' : 'AI chưa kết nối – dùng kịch bản tự viết / giọng tải lên';
  return h('span', { class: 'badge ' + aiStatus, title: aiEndpoint() }, '● ' + txt);
}
function viewScript(v: HTMLElement) {
  if (!P.scenes.length) { P.scenes = buildScenes(P); save(); }
  const list = h('div', { class: 'scenes' });
  const tone = h('select', { 'aria-label': 'Giọng văn' }, ...['phóng sự truyền hình trang trọng, truyền cảm', 'sang trọng, cao cấp, đẳng cấp', 'trẻ trung, năng động, hiện đại'].map((t) => h('option', { value: t }, t[0].toUpperCase() + t.slice(1))));
  const voiceSel = h('select', { 'aria-label': 'Giọng đọc', onchange: (e: any) => { P.voice.name = e.target.value; save(); } }, ...VOICES.map(([id, lb]) => h('option', { value: id, selected: P.voice.name === id }, lb)));
  const busy = (b: HTMLButtonElement, on: boolean, txt?: string) => { b.disabled = on; if (txt) b.textContent = txt; };
  const btnAI = h('button', { class: 'btn', disabled: aiStatus !== 'ready', onclick: async () => {
    busy(btnAI, true, 'AI đang viết…');
    try {
      const pj = { name: P.name, location: P.location, area: P.area, figures: P.figures, sides: P.sides, description: P.description, interviewName: P.interview.name, interviewTitle: P.interview.title };
      const sc = P.scenes.filter((s) => s.enabled).map((s) => ({ id: s.id, type: s.type, title: s.title, info: sceneInfo(P, s), seconds: estimateDur(s, P.assets.find((a) => a.id === s.assetIds[0])?.duration) }));
      const out = await aiScript(pj, sc, tone.value);
      for (const o of out) { const s = P.scenes.find((x) => x.id === o.id); if (s && s.type !== 'interview') s.narration = o.narration; else if (s) s.narration = o.narration.length < 140 ? o.narration : ''; }
      save(); drawList(); toast('AI đã viết xong kịch bản – anh/chị có thể sửa từng cảnh', 'ok');
    } catch (e: any) { toast(e.message, 'err'); }
    busy(btnAI, false, '✦ AI viết kịch bản');
  } }, '✦ AI viết kịch bản');
  const ttsOne = async (s: Project['scenes'][number]) => {
    const text = s.narration.trim(); if (!text) return;
    const blob = await aiTts(text, P.voice.name, P.voice.style || undefined);
    if (s.ttsId) await db.delBlob(s.ttsId);
    s.ttsId = db.uid('v'); s.ttsText = text; await db.putBlob(s.ttsId, blob); save();
  };
  const btnTTS = h('button', { class: 'btn', disabled: aiStatus !== 'ready', onclick: async () => {
    const todo = P.scenes.filter((s) => s.enabled && s.narration.trim() && s.ttsText !== s.narration.trim());
    if (!todo.length) { toast('Mọi cảnh đã có giọng đọc khớp lời', 'info'); return; }
    let i = 0;
    for (const s of todo) { busy(btnTTS, true, 'Đang đọc ' + ++i + '/' + todo.length + '…'); try { await ttsOne(s); } catch (e: any) { toast('Cảnh "' + s.title + '": ' + e.message, 'err'); break; } drawList(); }
    busy(btnTTS, false, '🔊 AI đọc tất cả'); toast('Đã tạo giọng đọc', 'ok');
  } }, '🔊 AI đọc tất cả');
  const drawList = () => {
    list.innerHTML = '';
    P.scenes.forEach((s, i) => {
      const dur = h('small', {}); const vstat = h('small', {});
      const upd = () => {
        dur.textContent = '≈ ' + estimateDur(s, P.assets.find((a) => a.id === s.assetIds[0])?.duration) + ' giây · ' + words(s.narration) + ' từ';
        vstat.textContent = s.ttsId ? (s.ttsText === s.narration.trim() ? '✓ Có giọng đọc' : '⚠ Lời đã sửa – cần đọc lại') : '';
        vstat.className = s.ttsId && s.ttsText !== s.narration.trim() ? 'warn' : 'okc';
      };
      const play = h('button', { class: 'btn ghost sm', hidden: !s.ttsId, onclick: async () => { const b = s.ttsId && (await db.getBlob(s.ttsId)); if (b) new Audio(URL.createObjectURL(b)).play(); } }, '▶ Nghe');
      const one = h('button', { class: 'btn ghost sm', disabled: aiStatus !== 'ready', onclick: async () => { one.disabled = true; one.textContent = 'Đang đọc…'; try { await ttsOne(s); play.hidden = false; upd(); } catch (e: any) { toast(e.message, 'err'); } one.disabled = false; one.textContent = '🔊 AI đọc'; } }, '🔊 AI đọc');
      list.append(h('article', { class: 'scene' + (s.enabled ? '' : ' off') },
        h('div', { class: 'scene-head' },
          h('label', { class: 'switch', title: 'Bật/tắt cảnh' }, h('input', { type: 'checkbox', checked: s.enabled, onchange: (e: any) => { s.enabled = e.target.checked; save(); drawList(); } }), h('span', {})),
          h('b', {}, (i + 1) + '. ' + s.title), h('span', { class: 'tag' }, s.type)),
        h('textarea', { rows: 3, maxLength: 1200, value: s.narration, placeholder: s.type === 'interview' ? 'Lời dẫn ngắn (có thể để trống – người phỏng vấn tự nói)' : 'Lời thuyết minh cho cảnh này…', oninput: (e: any) => { s.narration = e.target.value; save(); upd(); } }),
        h('div', { class: 'scene-foot' }, dur, vstat, h('span', { class: 'sp' }), play, one)));
      upd();
    });
  };
  drawList();
  const own = h('input', { type: 'file', accept: 'audio/*', class: 'hidden-file', onchange: async (e: any) => {
    const f = e.target.files[0]; if (!f) return; const m = await importFile(f, 'voice'); if (!m) return;
    if (P.voice.customId) await db.delBlob(P.voice.customId); P.voice.customId = m.id; save(); toast('Đã thêm giọng đọc tải lên (' + Math.round(m.duration || 0) + ' giây)', 'ok'); render();
  } });
  v.append(
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Kịch bản thuyết minh'), aiBadge()),
      h('p', { class: 'muted' }, 'Phân cảnh được tạo tự động theo cấu trúc phóng sự: mở đầu → bản đồ khoanh lô → số liệu → phối cảnh → mặt bằng → clip → phỏng vấn → kết.'),
      h('div', { class: 'grid2' }, field('Giọng văn', tone), field('Giọng đọc AI', voiceSel)),
      h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => { P.scenes = buildScenes(P); save(); drawList(); toast('Đã cập nhật phân cảnh theo hình ảnh hiện có', 'ok'); } }, '↻ Cập nhật phân cảnh'), btnAI, btnTTS)),
    list,
    h('section', { class: 'card' }, h('h2', {}, 'Hoặc dùng giọng đọc của anh/chị'),
      h('p', { class: 'muted' }, 'Tải một bản thu âm cho cả video (mp3, m4a, wav). Khi có giọng AI theo cảnh, giọng AI sẽ được ưu tiên.'),
      h('div', { class: 'actions' }, h('label', { class: 'btn ghost' }, '🎙 Tải giọng đọc', own),
        P.voice.customId ? h('button', { class: 'btn ghost', onclick: async () => { await db.delBlob(P.voice.customId!); P.voice.customId = undefined; save(); render(); } }, 'Bỏ giọng tải lên') : null)),
  );
}

// ——— Bước 5: Âm thanh & thương hiệu ———
let musicAudio: AudioBufferSourceNode | null = null; let ac: AudioContext | null = null;
function viewSound(v: HTMLElement) {
  const moods = h('div', { class: 'moods' });
  const drawMoods = () => {
    moods.innerHTML = '';
    for (const m of MOODS) moods.append(h('div', { class: 'mood' + (P.music.mood === m.id && !P.music.customId ? ' on' : ''), onclick: () => { P.music.mood = m.id; save(); drawMoods(); } },
      h('b', {}, m.name), h('small', {}, m.desc),
      h('button', { class: 'btn ghost sm', onclick: async (e: Event) => { e.stopPropagation(); musicAudio?.stop(); ac ??= new AudioContext(); const buf = await renderMusic(m.id, 16); musicAudio = ac.createBufferSource(); musicAudio.buffer = buf; musicAudio.connect(ac.destination); musicAudio.start(); } }, '▶ Nghe thử')));
  };
  drawMoods();
  const mfile = h('input', { type: 'file', accept: 'audio/*', class: 'hidden-file', onchange: async (e: any) => { const f = e.target.files[0]; if (!f) return; const m = await importFile(f, 'music'); if (!m) return; if (P.music.customId) await db.delBlob(P.music.customId); P.music.customId = m.id; save(); render(); } });
  const brandCard = (b: BrandId) => {
    const cfg = brands[b]; const prev = h('canvas', { width: 520, height: 120, class: 'brand-prev' });
    const paint = async () => { const c = prev.getContext('2d')!; c.clearRect(0, 0, 520, 120); c.fillStyle = '#0b1020'; c.fillRect(0, 0, 520, 120); let logo: ImageBitmap | undefined; if (cfg.logoId) { const bl = await db.getBlob(cfg.logoId); if (bl) logo = await createImageBitmap(bl); } await document.fonts.ready; drawBrandMark(c, cfg, logo, 260, 25, 70, 'center'); };
    paint();
    const sv = () => { db.saveBrands(brands); applyBrand(); paint(); };
    const logoIn = h('input', { type: 'file', accept: 'image/*', class: 'hidden-file', onchange: async (e: any) => { const f = e.target.files[0]; if (!f) return; const m = await importFile(f, 'logo'); if (!m) return; if (cfg.logoId) await db.delBlob(cfg.logoId); cfg.logoId = m.id; sv(); render(); } });
    return h('div', { class: 'brand' + (P.brand === b ? ' on' : '') }, prev,
      h('div', { class: 'grid2' }, field('Tên hiển thị', h('input', { value: cfg.name, maxLength: 24, oninput: (e: any) => { cfg.name = e.target.value || (b === 'GA' ? 'GA' : 'HP-DESIGN'); sv(); } })), field('Màu nhận diện', h('input', { type: 'color', value: cfg.color, oninput: (e: any) => { cfg.color = e.target.value; sv(); } }))),
      field('Khẩu hiệu', h('input', { value: cfg.tagline, maxLength: 60, oninput: (e: any) => { cfg.tagline = e.target.value; sv(); } })),
      h('div', { class: 'actions' }, h('label', { class: 'btn ghost sm' }, 'Tải logo (chỉ lưu trên máy này)', logoIn), cfg.logoId ? h('button', { class: 'btn ghost sm', onclick: async () => { await db.delBlob(cfg.logoId!); cfg.logoId = undefined; sv(); render(); } }, 'Dùng dấu chữ') : null,
        h('button', { class: 'btn sm', disabled: P.brand === b, onclick: () => { P.brand = b; save(); applyBrand(); shell(); } }, P.brand === b ? '✓ Đang dùng' : 'Dùng cho dự án này')));
  };
  v.append(
    h('section', { class: 'card' }, h('h2', {}, 'Nhạc nền'), h('p', { class: 'muted' }, 'Nhạc được máy tự tổng hợp ngay trên trình duyệt nên không vướng bản quyền. Nhạc tự giảm âm lượng khi có lời đọc.'), moods,
      field('Âm lượng nhạc', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: String(P.music.volume), oninput: (e: any) => { P.music.volume = +e.target.value; save(); } })),
      h('div', { class: 'actions' }, h('label', { class: 'btn ghost sm' }, '♫ Tải nhạc của anh/chị', mfile), P.music.customId ? h('span', { class: 'okc' }, '✓ Đang dùng nhạc tải lên') : null,
        P.music.customId ? h('button', { class: 'btn ghost sm', onclick: async () => { await db.delBlob(P.music.customId!); P.music.customId = undefined; save(); render(); } }, 'Bỏ nhạc tải lên') : null,
        h('button', { class: 'btn ghost sm', onclick: () => musicAudio?.stop() }, '■ Dừng nghe'))),
    h('section', { class: 'card' }, h('h2', {}, 'Phụ đề'), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: P.captions, onchange: (e: any) => { P.captions = e.target.checked; save(); } }), ' Hiện phụ đề lời thuyết minh trong video')),
    h('section', { class: 'card' }, h('h2', {}, 'Thương hiệu'), h('p', { class: 'muted' }, 'GA và HP-DESIGN được cấu hình riêng. Logo tải lên chỉ lưu trong trình duyệt của máy này.'), h('div', { class: 'brands' }, brandCard('GA'), brandCard('HP'))),
  );
}

// ——— Bước 6: Xuất video ———
let lastResults: { aspect: Aspect; url: string; res: ExportResult; name: string }[] = [];
let previewStop: (() => void) | null = null;
function viewExport(v: HTMLElement) {
  const caps = h('div', { class: 'caps muted' }, 'Đang kiểm tra trình duyệt…');
  (async () => {
    if (!webCodecsOk()) { caps.innerHTML = ''; caps.append(h('div', { class: 'warn' }, '⚠ Trình duyệt này chưa hỗ trợ WebCodecs nên chưa xuất được MP4. Hãy dùng Chrome hoặc Edge bản mới (máy tính hoặc Android), hoặc Safari 26+.')); return; }
    const vc = await pickVideoCodec(1080, 1920); const a = await pickAudioCodec();
    caps.innerHTML = ''; caps.append(h('div', {}, vc ? '✓ Mã hoá video H.264 (' + vc + ')' : '⚠ Không có bộ mã hoá H.264'),
      h('div', {}, a === 'aac' ? '✓ Âm thanh AAC' : a === 'opus' ? '⚠ Trình duyệt này không có bộ mã hoá AAC, âm thanh sẽ là Opus trong MP4 (xem tốt trên máy tính/Android; nên xuất trên Windows/macOS/điện thoại để có AAC chuẩn cho Facebook/TikTok).' : '⚠ Không mã hoá được âm thanh'));
  })();
  const sel = new Set<Aspect>(['9:16']);
  const asp = h('div', { class: 'seg big' }, ...(['9:16', '16:9'] as Aspect[]).map((a) => h('button', { class: sel.has(a) ? 'on' : '', 'data-aspect': a, onclick: (e: any) => { sel.has(a) ? sel.size > 1 && sel.delete(a) : sel.add(a); (e.currentTarget as HTMLElement).classList.toggle('on', sel.has(a)); } },
    h('b', {}, a), h('small', {}, a === '9:16' ? '1080×1920 · Reels/TikTok' : '1920×1080 · YouTube'))));
  const stage = h('canvas', { class: 'stage', width: 540, height: 960 });
  const status = h('div', { class: 'status' }); const bar = h('div', { class: 'bar' }, h('i', {}));
  const setProg = (f: number, msg: string) => { (bar.firstChild as HTMLElement).style.width = Math.round(f * 100) + '%'; status.textContent = msg; };
  const results = h('div', { class: 'results-list' });
  const drawResults = () => {
    results.innerHTML = ''; document.getElementById('no-results')?.remove();
    for (const r of lastResults) results.append(h('div', { class: 'result-item' }, h('video', { src: r.url, controls: true, playsInline: true, class: r.aspect === '9:16' ? 'vert' : '' }),
      h('div', {}, h('b', {}, r.aspect + ' · ' + r.res.duration.toFixed(1) + ' giây · ' + (r.res.blob.size / 1048576).toFixed(1) + ' MB'),
        h('small', {}, 'H.264 + ' + (r.res.audioCodec === 'aac' ? 'AAC' : r.res.audioCodec === 'opus' ? 'Opus' : 'không tiếng') + ' · dựng trong ' + Math.round(r.res.seconds) + ' giây'),
        h('a', { class: 'btn', href: r.url, download: r.name, 'data-download': r.aspect }, '⤓ Tải video ' + r.aspect))));
  };
  drawResults();
  const btnPrev = h('button', { class: 'btn ghost', onclick: async () => {
    if (previewStop) { previewStop(); return; }
    const a = [...sel][0]; const [W, H] = a === '9:16' ? [540, 960] : [960, 540]; stage.width = W; stage.height = H;
    btnPrev.textContent = 'Đang chuẩn bị…';
    try {
      const pr = await prepare(P, brands, W, H, (m, f) => setProg(f ?? 0, m)); const audio = await mixAudio(pr);
      ac ??= new AudioContext(); await ac.resume(); const src = ac.createBufferSource(); src.buffer = audio; src.connect(ac.destination);
      const ctx = stage.getContext('2d')!; const t0 = ac.currentTime + 0.1; src.start(t0); let run = true;
      previewStop = () => { run = false; try { src.stop(); } catch { /* */ } pr.cleanup(); previewStop = null; btnPrev.textContent = '▶ Xem trước'; };
      btnPrev.textContent = '■ Dừng';
      const loop = async () => { if (!run) return; const T = ac!.currentTime - t0; if (T >= pr.rc.total) { previewStop?.(); return; } await drawFrame(ctx, pr.rc, Math.max(0, T)); setProg(T / pr.rc.total, 'Xem trước ' + T.toFixed(1) + ' / ' + pr.rc.total.toFixed(1) + ' giây'); requestAnimationFrame(loop); };
      loop();
    } catch (e: any) { toast(e.message, 'err'); btnPrev.textContent = '▶ Xem trước'; previewStop = null; }
  } }, '▶ Xem trước');
  let abort: AbortController | null = null;
  const btnExp = h('button', { class: 'btn primary', id: 'btn-export', onclick: async () => {
    if (abort) { abort.abort(); return; }
    if (!webCodecsOk()) { toast('Trình duyệt chưa hỗ trợ xuất MP4', 'err'); return; }
    previewStop?.(); abort = new AbortController(); btnExp.textContent = '■ Huỷ xuất';
    try {
      for (const a of (['9:16', '16:9'] as Aspect[]).filter((x) => sel.has(x))) {
        const [W, H] = a === '9:16' ? [1080, 1920] : [1920, 1080];
        const pr = await prepare(P, brands, W, H, (m, f) => setProg(f ?? 0, a + ': ' + m));
        setProg(0, a + ': Đang trộn âm thanh…'); const audio = await mixAudio(pr);
        const res = await exportMp4(pr, audio, (f, m) => setProg(f, a + ': ' + m), abort.signal); pr.cleanup();
        (window as any).__pipromo.lastTimeline = pr.rc.timeline.map((x) => x.scene.id + '@' + x.start.toFixed(1) + '+' + x.dur.toFixed(1) + (x.voiceDur ? ' v' + x.voiceDur.toFixed(1) : '')).join(' | ');
        const name = 'pipromo-' + slug(P.name) + '-' + a.replace(':', 'x') + '.mp4';
        lastResults = lastResults.filter((r) => r.aspect !== a); lastResults.push({ aspect: a, url: URL.createObjectURL(res.blob), res, name }); drawResults();
        toast('Đã xuất video ' + a, 'ok');
      }
      setProg(1, 'Xong! Bấm "Tải video" để lưu về máy.');
    } catch (e: any) { toast(e.message || String(e), 'err'); setProg(0, 'Lỗi: ' + (e.message || e)); }
    abort = null; btnExp.textContent = '⬇ Xuất video MP4';
  } }, '⬇ Xuất video MP4');
  v.append(
    h('section', { class: 'card' }, h('h2', {}, 'Xuất video'), caps, h('p', { class: 'muted' }, 'Chọn khổ (có thể chọn cả hai):'), asp,
      h('div', { class: 'actions' }, btnPrev, btnExp), bar, status),
    h('section', { class: 'card stage-wrap' }, stage),
    h('section', { class: 'card' }, h('h2', {}, 'Video đã xuất'), lastResults.length ? null : h('p', { class: 'muted', id: 'no-results' }, 'Chưa có video. Video xuất xong sẽ hiện ở đây.'), results),
  );
  // Khung tĩnh đầu tiên để xem bố cục
  (async () => { try { const pr = await prepare(P, brands, 540, 960, () => {}, { skipMap: true }); await drawFrame(stage.getContext('2d')!, pr.rc, 2.5); pr.cleanup(); } catch { /* chưa có cảnh */ } })();
}

// ——— Danh sách dự án ———
async function openProjects() {
  const list = await db.listProjects();
  const dlg = h('dialog', { class: 'sheet' });
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(h('div', { class: 'card-head' }, h('h2', {}, 'Dự án của anh/chị'), h('button', { class: 'icon', 'aria-label': 'Đóng', onclick: close }, '✕')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: async () => { P = emptyProject(); await db.saveProject(P); await db.setSetting('current', P.id); close(); step = 0; applyBrand(); shell(); } }, '+ Dự án mới'),
      h('button', { class: 'btn ghost', id: 'btn-demo', onclick: async () => { await loadDemo(); close(); } }, '✦ Tạo dự án mẫu')),
    ...list.map((p) => h('div', { class: 'proj' + (p.id === P.id ? ' on' : '') },
      h('button', { class: 'proj-open', onclick: async () => { P = p; await db.setSetting('current', p.id); close(); applyBrand(); shell(); } }, h('b', {}, p.name || 'Chưa đặt tên'), h('small', {}, new Date(p.updatedAt).toLocaleString('vi-VN'))),
      h('button', { class: 'icon', 'aria-label': 'Xoá dự án', onclick: async () => { if (!confirm('Xoá dự án "' + (p.name || 'chưa đặt tên') + '" khỏi máy này?')) return; await db.deleteProject(p); if (p.id === P.id) { P = emptyProject(); await db.saveProject(P); } close(); shell(); } }, '🗑'))));
  document.body.append(dlg); dlg.showModal();
}
async function loadDemo() {
  toast('Đang tạo dự án mẫu…'); P = await createDemo(); P.scenes = buildScenes(P); await db.saveProject(P); await db.setSetting('current', P.id); applyBrand(); shell(); toast('Đã tạo dự án mẫu', 'ok');
}

// ——— Cài đặt app ———
let deferred: any = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; initInstallButton(); });
window.addEventListener('appinstalled', () => { deferred = null; toast('Đã cài PiPromo', 'ok'); initInstallButton(); });
function initInstallButton() {
  const b = document.getElementById('btn-install') as HTMLButtonElement | null; if (!b) return;
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  b.hidden = !!standalone || (!deferred && !ios);
  b.onclick = async () => {
    if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; initInstallButton(); }
    else toast('Trên iPhone/iPad: bấm nút Chia sẻ ⬆ rồi chọn "Thêm vào MH chính".', 'info');
  };
}

// ——— Khởi động ———
async function boot() {
  brands = await db.getBrands();
  const cur = await db.getSetting<string | null>('current', null);
  const got = cur ? await db.getProject(cur) : undefined;
  if (got) P = got; else { const l = await db.listProjects(); if (l[0]) P = l[0]; else { await db.saveProject(P); } await db.setSetting('current', P.id); }
  applyBrand(); shell();
  pingAi().then((s) => { aiStatus = s; if (step === 3) render(); });
  initPwa((msg, kind) => toast(msg, kind));
  (window as any).__pipromo = { loadDemo, go, get project() { return P; }, aiStatus: () => aiStatus };
}
boot();

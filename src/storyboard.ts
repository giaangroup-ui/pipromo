// Tạo phân cảnh mặc định theo cấu trúc phóng sự (tham chiếu bản tin QNgTV).
import type { Project, Scene, Figure } from './types';

export function buildScenes(p: Project): Scene[] {
  const old = new Map(p.scenes.map((s) => [s.id, s]));
  const keep = (s: Scene): Scene => {
    const o = old.get(s.id);
    return o ? { ...s, narration: o.narration, enabled: o.enabled, ttsId: o.ttsId, ttsText: o.ttsText } : s;
  };
  const ids = (k: string) => p.assets.filter((a) => a.kind === k).map((a) => a.id);
  const flycam = ids('flycam'), render = ids('render'), plan = ids('plan'), clips = ids('clip'), inter = ids('interview');
  const figs: Figure[] = p.figures.filter((f) => f.value.trim());
  const out: Scene[] = [];
  const S = (id: string, type: Scene['type'], title: string, assetIds: string[], extra: Partial<Scene> = {}): Scene =>
    keep({ id, type, title, narration: '', assetIds, enabled: true, ...extra });

  out.push(S('intro', 'intro', 'Mở đầu – tên dự án', (flycam[0] ? [flycam[0]] : render.slice(0, 1))));
  if (p.map && p.map.polygon.length >= 3) out.push(S('map', 'map', 'Vị trí & ranh giới lô đất', []));
  if (flycam.length > 1) out.push(S('flycam', 'flycam', 'Toàn cảnh flycam', flycam.slice(1)));
  for (let i = 0; i < figs.length; i += 2) {
    const bg = [...flycam, ...render];
    out.push(S('fig-' + i / 2, 'figures', 'Số liệu nổi bật ' + (i / 2 + 1), bg.length ? [bg[(i / 2) % bg.length]] : [], { figures: figs.slice(i, i + 2) }));
  }
  if (render.length) out.push(S('gallery', 'gallery', 'Phối cảnh công trình', render));
  if (plan.length) out.push(S('plan', 'plan', 'Mặt bằng tổng thể', plan));
  clips.forEach((c, i) => out.push(S('clip-' + c, 'clip', 'Video thực tế ' + (i + 1), [c])));
  if (inter.length) out.push(S('interview', 'interview', 'Phỏng vấn', [inter[0]]));
  out.push(S('outro', 'outro', 'Kết – thương hiệu', []));
  return out;
}

export const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
export const MIN_DUR: Record<string, number> = { intro: 5, map: 11, figures: 5, gallery: 6, flycam: 5, plan: 5, clip: 4, interview: 4, outro: 4.5 };

/** Gợi ý thời lượng (giây) khi chưa có giọng đọc. */
export function estimateDur(s: Scene, clipDur?: number): number {
  const byText = s.narration.trim() ? words(s.narration) / 2.6 + 1 : 0;
  let d = Math.max(MIN_DUR[s.type] ?? 5, byText);
  if (s.type === 'gallery') d = Math.max(d, s.assetIds.length * 3);
  if (s.type === 'flycam') d = Math.max(d, s.assetIds.length * 3.5);
  if (s.type === 'interview' && clipDur) d = Math.min(clipDur, 45);
  if (s.type === 'clip' && clipDur && !s.narration.trim()) d = Math.min(clipDur, 12);
  return Math.round(d * 10) / 10;
}

export function sceneInfo(p: Project, s: Scene): string {
  switch (s.type) {
    case 'map': {
      const sd = p.sides; const parts = [['Bắc', sd.north], ['Nam', sd.south], ['Đông', sd.east], ['Tây', sd.west]].filter((x) => x[1]).map((x) => x[0] + ': ' + x[1]);
      return 'Diện tích ' + (p.area || '?') + (parts.length ? '; giáp ranh ' + parts.join(', ') : '');
    }
    case 'figures': return (s.figures ?? []).map((f) => f.label + ' ' + f.value).join('; ');
    case 'gallery': return s.assetIds.length + ' ảnh phối cảnh';
    case 'interview': return 'Phỏng vấn ' + p.interview.name + ' – ' + p.interview.title + ' (người được phỏng vấn tự nói, lời dẫn rất ngắn hoặc để trống)';
    case 'outro': return 'Thương hiệu, liên hệ: ' + (p.contact || '');
    default: return s.title;
  }
}

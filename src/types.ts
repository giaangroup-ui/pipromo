export type BrandId = 'GA' | 'HP';
export type AssetKind = 'flycam' | 'render' | 'plan' | 'clip' | 'interview' | 'voice' | 'music' | 'logo' | 'tts';
export type SceneType = 'intro' | 'map' | 'figures' | 'gallery' | 'flycam' | 'plan' | 'clip' | 'interview' | 'outro';
export type Aspect = '9:16' | '16:9';

export interface Figure { label: string; value: string }
export interface AssetMeta { id: string; kind: AssetKind; name: string; mime: string; w?: number; h?: number; duration?: number }
export interface Sides { north: string; south: string; east: string; west: string }
export interface ProjectMap { center: [number, number]; zoom: number; polygon: [number, number][] }

export interface Scene {
  id: string;
  type: SceneType;
  title: string;
  narration: string;
  assetIds: string[];
  figures?: Figure[];
  enabled: boolean;
  /** asset id của giọng đọc AI cho cảnh này */
  ttsId?: string;
  /** chữ đã đọc (để biết giọng có còn khớp với lời không) */
  ttsText?: string;
}

export interface Project {
  id: string;
  name: string;
  location: string;
  area: string;
  description: string;
  contact: string;
  figures: Figure[];
  sides: Sides;
  map: ProjectMap | null;
  assets: AssetMeta[];
  interview: { name: string; title: string };
  scenes: Scene[];
  brand: BrandId;
  music: { mood: string; volume: number; customId?: string };
  voice: { name: string; customId?: string; style: string };
  captions: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface BrandCfg { name: string; tagline: string; color: string; logoId?: string }
export type Brands = Record<BrandId, BrandCfg>;

export const emptyProject = (): Project => ({
  id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  name: '', location: '', area: '', description: '', contact: '',
  figures: [{ label: 'Diện tích', value: '' }],
  sides: { north: '', south: '', east: '', west: '' },
  map: null, assets: [], interview: { name: '', title: '' }, scenes: [],
  brand: 'GA', music: { mood: 'luxury', volume: 0.6 }, voice: { name: 'Charon', style: '' }, captions: true,
  createdAt: Date.now(), updatedAt: Date.now(),
});

export const defaultBrands = (): Brands => ({
  GA: { name: 'GA', tagline: 'Kiến trúc · Quy hoạch · Đầu tư', color: '#d4a84b' },
  HP: { name: 'HP-DESIGN', tagline: 'Thiết kế kiến trúc & nội thất', color: '#2bb3c0' },
});

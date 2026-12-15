// Dự án mẫu: ảnh tự vẽ bằng canvas (không dùng ảnh có bản quyền), số liệu minh hoạ.
import type { Project, AssetMeta } from './types';
import { emptyProject } from './types';
import { putBlob, uid } from './db';

const rnd = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
function cv(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; }

function aerial(seed: number) {
  const [c, g] = cv(2400, 1600); const r = rnd(seed);
  g.fillStyle = '#5d6b4c'; g.fillRect(0, 0, 2400, 1600);
  for (let i = 0; i < 900; i++) { g.fillStyle = ['#7b7f74', '#9c9384', '#b5aa98', '#6f7d5c', '#c9c2b5', '#8e3b2f'][Math.floor(r() * 6)]; g.fillRect(r() * 2400, r() * 1600, 20 + r() * 70, 20 + r() * 60); }
  g.strokeStyle = '#d6d0c4'; g.lineWidth = 34; g.beginPath(); g.moveTo(0, 520); g.lineTo(2400, 640); g.moveTo(900, 0); g.lineTo(1020, 1600); g.stroke();
  g.fillStyle = '#2f5d6b'; g.beginPath(); g.moveTo(0, 1250); g.bezierCurveTo(700, 1100, 1500, 1500, 2400, 1300); g.lineTo(2400, 1600); g.lineTo(0, 1600); g.fill();
  g.fillStyle = '#6d8a4a'; g.fillRect(1080, 700, 380, 300); g.strokeStyle = '#4fb3ff'; g.lineWidth = 8; g.strokeRect(1080, 700, 380, 300);
  const sky = g.createLinearGradient(0, 0, 0, 500); sky.addColorStop(0, 'rgba(255,220,180,0.35)'); sky.addColorStop(1, 'rgba(255,220,180,0)'); g.fillStyle = sky; g.fillRect(0, 0, 2400, 500);
  return toBlob(c);
}
function render(seed: number, dusk: boolean) {
  const [c, g] = cv(2400, 1600); const r = rnd(seed);
  const sky = g.createLinearGradient(0, 0, 0, 1100);
  if (dusk) { sky.addColorStop(0, '#1b2a55'); sky.addColorStop(0.55, '#e0805a'); sky.addColorStop(1, '#f6c27a'); } else { sky.addColorStop(0, '#5aa0e6'); sky.addColorStop(1, '#d9ecfb'); }
  g.fillStyle = sky; g.fillRect(0, 0, 2400, 1600);
  for (let i = 0; i < 14; i++) { const w = 120 + r() * 160, h = 200 + r() * 420, x = r() * 2400; g.fillStyle = dusk ? '#2a3150' : '#9fb3c8'; g.fillRect(x, 1150 - h, w, h); }
  // Tháp chính
  const tx = 900, tw = 600, top = 220; const tg = g.createLinearGradient(tx, 0, tx + tw, 0); tg.addColorStop(0, dusk ? '#20304d' : '#cfe3f3'); tg.addColorStop(1, dusk ? '#0f1a2e' : '#7f9fbf');
  g.fillStyle = tg; g.beginPath(); g.moveTo(tx + 60, top); g.lineTo(tx + tw - 60, top + 40); g.lineTo(tx + tw, 1150); g.lineTo(tx, 1150); g.closePath(); g.fill();
  for (let y = top + 70; y < 1120; y += 34) for (let x = tx + 40; x < tx + tw - 40; x += 46) { g.fillStyle = dusk ? (r() < 0.6 ? '#ffd27a' : '#33415f') : (r() < 0.5 ? '#e9f4ff' : '#9cb8d4'); g.fillRect(x, y, 30, 18); }
  g.fillStyle = dusk ? '#141b2b' : '#5b6b52'; g.fillRect(0, 1150, 2400, 450);
  g.fillStyle = dusk ? '#253a5c' : '#3f88b5'; g.fillRect(0, 1260, 2400, 120);
  for (let i = 0; i < 40; i++) { g.fillStyle = dusk ? '#1e3324' : '#3d6b3a'; g.beginPath(); g.arc(r() * 2400, 1180 + r() * 60, 30 + r() * 40, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = '600 40px sans-serif'; g.fillText('PHỐI CẢNH MINH HOẠ', 60, 1540);
  return toBlob(c);
}
function plan() {
  const [c, g] = cv(2000, 1500); g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, 2000, 1500);
  g.strokeStyle = '#c0392b'; g.setLineDash([30, 14]); g.lineWidth = 6; g.strokeRect(250, 200, 1500, 1100); g.setLineDash([]);
  g.fillStyle = '#e8dcc6'; g.fillRect(500, 380, 700, 520); g.strokeStyle = '#333'; g.lineWidth = 5; g.strokeRect(500, 380, 700, 520);
  g.fillStyle = '#9fd3e6'; g.fillRect(1300, 420, 300, 200); g.strokeRect(1300, 420, 300, 200);
  g.fillStyle = '#cfcfcf'; g.fillRect(400, 1000, 1200, 180);
  for (let i = 0; i < 26; i++) { g.fillStyle = '#7fb069'; g.beginPath(); g.arc(300 + (i % 13) * 115, i < 13 ? 260 : 1240, 34, 0, 7); g.fill(); }
  g.fillStyle = '#222'; g.font = '700 46px sans-serif'; g.fillText('KHỐI KHÁCH SẠN 18 TẦNG', 560, 650); g.font = '500 36px sans-serif'; g.fillText('HỒ BƠI', 1370, 530); g.fillText('BÃI ĐỖ XE', 860, 1100);
  g.font = '700 40px sans-serif'; g.fillText('MẶT BẰNG TỔNG THỂ (MINH HOẠ)', 250, 120);
  g.beginPath(); g.moveTo(1850, 150); g.lineTo(1880, 230); g.lineTo(1820, 230); g.closePath(); g.fill(); g.fillText('B', 1835, 280);
  return toBlob(c);
}

export async function createDemo(): Promise<Project> {
  const p = emptyProject();
  Object.assign(p, {
    name: 'Khách sạn mẫu Bờ Sông Trà', location: 'Trung tâm TP. Quảng Ngãi (dữ liệu minh hoạ)', area: '2.488 m²',
    description: 'Dự án minh hoạ: khu đất vàng trung tâm đô thị, định hướng khách sạn 4-5 sao, gần quảng trường và hồ trung tâm.',
    contact: 'Hotline: 0900 000 000 (minh hoạ)',
    figures: [{ label: 'Diện tích khu đất', value: '2.488 m²' }, { label: 'Dân số khu vực', value: '61.000 người' }, { label: 'Chiều cao dự kiến', value: '18 tầng' }, { label: 'Phòng khách sạn', value: '220 phòng' }],
    sides: { north: 'Đường Lê Lợi', south: 'Khu dân cư hiện hữu', east: 'Đường Phan Bội Châu', west: 'Công viên trung tâm' },
    map: { center: [15.12105, 108.80245], zoom: 18, polygon: [[15.12128, 108.80218], [15.12131, 108.80268], [15.12083, 108.80272], [15.1208, 108.80222]] },
    interview: { name: 'Nguyễn Văn A', title: 'Đại diện chủ đầu tư (minh hoạ)' },
  });
  const add = async (kind: AssetMeta['kind'], name: string, b: Blob) => { const id = uid(); await putBlob(id, b); p.assets.push({ id, kind, name, mime: b.type, w: 2400, h: 1600 }); };
  await add('flycam', 'flycam-1.jpg', await aerial(11));
  await add('flycam', 'flycam-2.jpg', await aerial(29));
  await add('render', 'phoi-canh-1.jpg', await render(5, true));
  await add('render', 'phoi-canh-2.jpg', await render(17, false));
  await add('plan', 'mat-bang.jpg', await plan());
  return p;
}

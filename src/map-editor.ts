// Trình soạn bản đồ: tìm vị trí, vẽ ranh lô đất (Leaflet + Leaflet-Geoman free), hiển thị giáp ranh.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '@geoman-io/leaflet-geoman-free';
import '@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css';
import type { Project } from './types';
import { ESRI_URL } from './tiles';

const VI = {
  tooltips: { firstVertex: 'Chạm để đặt điểm đầu tiên', continueLine: 'Chạm để thêm điểm', finishLine: 'Chạm điểm bất kỳ để kết thúc', finishPoly: 'Chạm điểm đầu tiên để khép kín ranh', placeMarker: 'Chạm để đặt ghim' },
  actions: { finish: 'Xong', cancel: 'Huỷ', removeLastVertex: 'Xoá điểm cuối' },
  buttonTitles: { drawPolyButton: 'Vẽ ranh lô đất', editButton: 'Sửa đỉnh', dragButton: 'Di chuyển', deleteButton: 'Xoá ranh' },
};

/** Diện tích đa giác (m²) theo công thức cầu (đủ chính xác cho lô đất). */
export function polygonArea(pts: [number, number][]): number {
  const R = 6378137; let a = 0; const n = pts.length; if (n < 3) return 0;
  for (let i = 0; i < n; i++) {
    const [la1, lo1] = pts[i], [la2, lo2] = pts[(i + 1) % n];
    a += ((lo2 - lo1) * Math.PI) / 180 * (2 + Math.sin((la1 * Math.PI) / 180) + Math.sin((la2 * Math.PI) / 180));
  }
  return Math.abs((a * R * R) / 2);
}

export interface MapEditor { destroy(): void; refreshSides(): void; flyTo(lat: number, lng: number, z?: number): void }

export function mountMap(el: HTMLElement, p: Project, onChange: () => void): MapEditor {
  const map = L.map(el, { zoomControl: true, attributionControl: true, maxZoom: 20 }).setView(p.map?.center ?? [16.05, 107.9], p.map?.zoom ?? (p.map ? 17 : 6));
  const sat = L.tileLayer(ESRI_URL, { maxZoom: 20, maxNativeZoom: 19, attribution: 'Ảnh vệ tinh © <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, Maxar, Earthstar Geographics, cộng đồng GIS' }).addTo(map);
  const labels = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Nhãn © Esri' }).addTo(map);
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
  L.control.layers({ 'Vệ tinh': sat, 'Bản đồ đường (OSM)': osm }, { 'Tên địa danh': labels }, { position: 'topright' }).addTo(map);
  void sat;
  const pm = (map as any).pm;
  pm.setLang('vi', VI, 'en');
  pm.addControls({ position: 'topleft', drawMarker: false, drawCircleMarker: false, drawPolyline: false, drawRectangle: false, drawCircle: false, drawText: false, cutPolygon: false, rotateMode: false, drawPolygon: true, editMode: true, dragMode: true, removalMode: true });
  pm.setPathOptions({ color: '#4fb3ff', weight: 3, fillOpacity: 0.15 });

  let poly: L.Polygon | null = null; const sideLayer = L.layerGroup().addTo(map);
  const save = () => {
    if (poly) {
      const ll = (poly.getLatLngs()[0] as L.LatLng[]).map((x) => [x.lat, x.lng] as [number, number]);
      p.map = { center: [map.getCenter().lat, map.getCenter().lng], zoom: map.getZoom(), polygon: ll };
    } else if (p.map) p.map = { ...p.map, polygon: [], center: [map.getCenter().lat, map.getCenter().lng], zoom: map.getZoom() };
    else p.map = { center: [map.getCenter().lat, map.getCenter().lng], zoom: map.getZoom(), polygon: [] };
    refreshSides(); onChange();
  };
  const bind = (l: L.Polygon) => { l.on('pm:edit', save); l.on('pm:dragend', save); l.on('pm:remove', () => { poly = null; save(); }); };
  if (p.map && p.map.polygon.length >= 3) { poly = L.polygon(p.map.polygon, { color: '#4fb3ff', weight: 3, fillOpacity: 0.15 }).addTo(map); bind(poly); }
  map.on('pm:create', (e: any) => { if (poly) map.removeLayer(poly); poly = e.layer as L.Polygon; bind(poly); save(); });
  map.on('moveend', () => { if (p.map) { p.map.center = [map.getCenter().lat, map.getCenter().lng]; p.map.zoom = map.getZoom(); onChange(); } });

  function refreshSides() {
    sideLayer.clearLayers(); if (!poly) return;
    const b = poly.getBounds(); const c = b.getCenter(); const dLat = (b.getNorth() - b.getSouth()) * 0.35 + 0.00005, dLng = (b.getEast() - b.getWest()) * 0.35 + 0.00005;
    const items: [string, string, L.LatLngExpression][] = [
      ['Bắc', p.sides.north, [b.getNorth() + dLat, c.lng]], ['Nam', p.sides.south, [b.getSouth() - dLat, c.lng]],
      ['Đông', p.sides.east, [c.lat, b.getEast() + dLng]], ['Tây', p.sides.west, [c.lat, b.getWest() - dLng]]];
    for (const [d, name, pos] of items) if (name.trim()) {
      const div = document.createElement('div'); div.className = 'side-tag'; const s = document.createElement('small'); s.textContent = 'Phía ' + d; const t = document.createElement('b'); t.textContent = name; div.append(s, t);
      L.marker(pos, { icon: L.divIcon({ className: 'side-icon', html: div.outerHTML, iconSize: undefined as any }), interactive: false }).addTo(sideLayer);
    }
  }
  refreshSides();
  setTimeout(() => map.invalidateSize(), 50);
  return { destroy: () => map.remove(), refreshSides, flyTo: (lat, lng, z = 18) => map.flyTo([lat, lng], z) };
}

export interface Place { name: string; lat: number; lng: number }
export async function searchPlace(q: string): Promise<Place[]> {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q);
  if (m) return [{ name: 'Toạ độ ' + m[1] + ', ' + m[2], lat: +m[1], lng: +m[2] }];
  const u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=vi&countrycodes=vn&q=' + encodeURIComponent(q);
  const r = await fetch(u, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Không tìm được địa điểm (' + r.status + ')');
  return ((await r.json()) as any[]).map((x) => ({ name: x.display_name, lat: +x.lat, lng: +x.lon }));
}

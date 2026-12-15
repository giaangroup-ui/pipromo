// Lưu trữ cục bộ bằng IndexedDB: dự án, tệp (ảnh/video/âm thanh), cài đặt.
import type { Project, Brands } from './types';
import { defaultBrands } from './types';

const DB = 'pipromo';
let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('projects', { keyPath: 'id' });
      d.createObjectStore('assets');
      d.createObjectStore('settings');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((res, rej) => {
    const t = d.transaction(store, mode); const req = fn(t.objectStore(store));
    req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error);
  }));
}

export const saveProject = (p: Project) => tx('projects', 'readwrite', (s) => s.put({ ...p, updatedAt: Date.now() }));
export const getProject = (id: string) => tx<Project | undefined>('projects', 'readonly', (s) => s.get(id));
export const listProjects = async () => (await tx<Project[]>('projects', 'readonly', (s) => s.getAll())).sort((a, b) => b.updatedAt - a.updatedAt);
export const deleteProjectRow = (id: string) => tx('projects', 'readwrite', (s) => s.delete(id));

export const putBlob = (id: string, b: Blob) => tx('assets', 'readwrite', (s) => s.put(b, id));
export const getBlob = (id: string) => tx<Blob | undefined>('assets', 'readonly', (s) => s.get(id));
export const delBlob = (id: string) => tx('assets', 'readwrite', (s) => s.delete(id));

export async function deleteProject(p: Project) {
  for (const a of p.assets) await delBlob(a.id);
  for (const s of p.scenes) if (s.ttsId) await delBlob(s.ttsId);
  await deleteProjectRow(p.id);
}

export async function getSetting<T>(k: string, def: T): Promise<T> {
  const v = await tx<T | undefined>('settings', 'readonly', (s) => s.get(k));
  return v === undefined ? def : v;
}
export const setSetting = (k: string, v: unknown) => tx('settings', 'readwrite', (s) => s.put(v, k));
export const getBrands = () => getSetting<Brands>('brands', defaultBrands());
export const saveBrands = (b: Brands) => setSetting('brands', b);

export const uid = (p = 'a') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Service worker tự cập nhật: khi có bản mới hiện thanh "Có bản mới" để tải lại.
import { registerSW } from 'virtual:pwa-register';

export function initPwa(toast: (m: string, k?: 'ok' | 'err' | 'info') => void) {
  if (!('serviceWorker' in navigator)) return;
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      const bar = document.getElementById('update-bar')!; bar.hidden = false;
      (document.getElementById('btn-update') as HTMLButtonElement).onclick = () => updateSW(true);
      (document.getElementById('btn-later') as HTMLButtonElement).onclick = () => (bar.hidden = true);
    },
    onOfflineReady() { toast('PiPromo đã sẵn sàng dùng ngoại tuyến', 'ok'); },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // Kiểm tra bản mới mỗi 30 phút và khi quay lại app.
      setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    },
  });
}

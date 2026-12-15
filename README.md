# PiPromo – Video quảng bá dự án

PWA tạo video quảng bá dự án bất động sản / kiến trúc ngay trên trình duyệt (điện thoại và máy tính), theo cấu trúc phóng sự truyền hình: flycam lô đất → bản đồ vệ tinh khoanh ranh + mũi tên giáp ranh → số liệu chạy số → phối cảnh → mặt bằng → clip → phỏng vấn có lower-third → logo kết.

**Chạy thật:** https://giaangroup-ui.github.io/pipromo/

## Tính năng (bản 0.1)
- Nhập thông tin dự án, số liệu nổi bật (lặp), giáp ranh 4 phía, phỏng vấn (tên, chức danh).
- Tải ảnh flycam, phối cảnh, mặt bằng, clip, clip phỏng vấn. Dữ liệu lưu cục bộ (IndexedDB), không gửi lên máy chủ.
- Bản đồ: tìm địa chỉ (OSM Nominatim) hoặc nhập toạ độ, vẽ ranh lô (Leaflet-Geoman), đo diện tích, ảnh vệ tinh Esri.
- AI viết kịch bản tiếng Việt theo từng cảnh (sửa được) và AI đọc thuyết minh tiếng Việt (Gemini TTS) qua Supabase Edge Function "pipromo-ai" – không có khoá nào ở trình duyệt. Khi chưa có AI: tự viết kịch bản + tải giọng đọc của mình.
- Nhạc nền tự tổng hợp bằng WebAudio (4 tâm trạng), tự giảm âm lượng khi có lời đọc; hoặc tải nhạc riêng.
- Thương hiệu GA / HP-DESIGN cấu hình riêng (tên, màu, khẩu hiệu, logo tải lên chỉ lưu trên máy).
- Xuất MP4 9:16 (1080×1920) và 16:9 (1920×1080) hoàn toàn trên trình duyệt: Canvas 2D → WebCodecs (H.264 + AAC; nếu trình duyệt không có AAC thì Opus) → mp4-muxer.
- PWA: cài lên điện thoại/máy tính, tự kiểm tra bản mới và hiện "Có bản mới – Cập nhật".
- Chưa bật (Sắp có): AI tạo cảnh động từ ảnh (tính phí theo lượt).

## Phát triển
```bash
npm ci
npm run dev            # http://localhost:5173/pipromo/
npm run build
# Chạy hàm AI trên máy để thử (khoá lấy từ biến môi trường, không ghi ra file):
GEMINI_API_KEY=... npm run ai-dev   # http://localhost:8787
# Mở app với ?ai=http://localhost:8787 để dùng hàm AI cục bộ.
```

### Kiểm thử
```bash
npx playwright test                       # PWA + giao diện mobile/desktop (Google Chrome)
PIPROMO_EXPORT=1 PIPROMO_AI=http://localhost:8787 PIPROMO_ASSETS=/path/clips PIPROMO_OUT=/tmp/out npx playwright test -g "Xuất video"
```
Dùng Google Chrome (channel "chrome") vì Chromium của Playwright có thể thiếu bộ mã hoá H.264. Chrome trên Linux không có bộ mã hoá AAC nên video xuất trên Linux dùng âm thanh Opus.

### Triển khai hàm AI (Supabase)
```bash
supabase functions deploy pipromo-ai --project-ref <ref> --use-api --no-verify-jwt
```
Hàm dùng secret `GEMINI_API_KEY` sẵn có của project. CORS chỉ cho phép https://giaangroup-ui.github.io và localhost (thêm nguồn khác qua secret `PIPROMO_ALLOWED_ORIGINS`). Có giới hạn độ dài đầu vào và giới hạn lượt theo IP.

## Giấy phép & nguồn tham chiếu
Mã nguồn: MIT. Thư viện dùng:
- [Leaflet](https://github.com/Leaflet/Leaflet) – BSD-2-Clause
- [Leaflet-Geoman free](https://github.com/geoman-io/leaflet-geoman) – MIT
- [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) – MIT
- [vite-plugin-pwa](https://github.com/vite-pwa/vite-plugin-pwa) / Workbox – MIT
- Phông [Be Vietnam Pro](https://github.com/bettergui/BeVietnamPro) qua Fontsource – SIL OFL 1.1
- Ảnh vệ tinh: Esri World Imagery (© Esri, Maxar, Earthstar Geographics, cộng đồng GIS) – hiện ghi nguồn trong app và góc video. Kiểm tra điều khoản Esri trước khi dùng thương mại.
- Tìm địa chỉ: OpenStreetMap Nominatim (© OpenStreetMap contributors), theo chính sách sử dụng (chỉ tìm khi bấm nút).
- AI: Google Gemini API (văn bản + TTS) gọi từ máy chủ.
- Nhạc nền: tự tổng hợp bằng thuật toán, không dùng bản nhạc có sẵn.
- Không dùng Remotion. Dự án mẫu dùng ảnh tự vẽ bằng canvas và số liệu minh hoạ.

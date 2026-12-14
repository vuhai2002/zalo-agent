# Phase 05 - Dashboard, cấu hình, dọn dữ liệu model phụ

Ưu tiên: trung bình. Trạng thái: chờ duyệt. Phụ thuộc: phase 04.

## Yêu cầu

- Bỏ toàn bộ mục "Model sidecar mô tả ảnh" (base URL, model, key, nút test, nút xóa).
- Cài đặt còn lại duy nhất "Model chính đọc ảnh: Tự dò / Bật / Tắt" chuyển về trang Providers, cạnh model LLM (nó là thuộc tính của model chính; dòng `read_image` ở trang Tools không còn để chứa nó). Badge chế độ ảnh hiện cạnh đó: "Đọc ảnh trực tiếp" / "Không đọc được ảnh".
- `vision-routes.ts`: chỉ còn đọc/đổi chế độ; bỏ trường sidecar, route test sidecar, `DELETE /api/vision/sidecar`.
- Env: xóa `VISION_SIDECAR_BASE_URL`, `VISION_SIDECAR_MODEL`, `VISION_SIDECAR_API_KEY` khỏi schema và `docs/deployment-guide.md` (không nằm trong hai file `.env*.example`).
- Migration (chạy lúc boot sau deploy, idempotent): `DROP TABLE IF EXISTS image_descriptions`; xóa 3 dòng `vision_sidecar_*` khỏi `runtime_settings` (một dòng là API key - không để secret mồ côi trong DB). Dọn tham chiếu ở `media-store.ts`, `xoa-han-session.ts`.

## File

- Sửa: `web/src/pages/vision-settings-modal.tsx` (bỏ, hoặc rút thành ô chọn chế độ trên Providers), `web/src/pages/tools-page.tsx`, `web/src/pages/agent-tools-section.tsx`, trang Providers, `web/src/dashboard-api-client.ts`, `src/server/routes/vision-routes.ts`, `src/config/runtime-vision-settings.ts`, `src/config/env.ts`, `src/conversation/database.ts`, `src/conversation/media-store.ts`, `src/conversation/xoa-han-session.ts`.
- Test: `vision-routes.test.ts`, `runtime-vision-settings.test.ts`, `dashboard-server.test.ts`, `wipe-thread-context.test.ts`.

## Thành công

- Kiểm trên trình duyệt (dashboard chạy DB tạm, không account): Providers có ô chế độ đọc ảnh, Tools không còn dòng đọc ảnh, sáng/tối, điện thoại.
- Boot trên DB có sẵn bảng + 3 dòng cũ: bảng và dòng biến mất, boot lần hai không lỗi.

## Bảo mật

- Xóa dòng API key là cố ý. Không log giá trị.

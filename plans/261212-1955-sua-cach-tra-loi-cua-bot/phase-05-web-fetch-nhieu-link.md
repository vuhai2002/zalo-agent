# Phase 05 - web_fetch đọc nhiều link một lần

**Trạng thái:** chưa. **Tham khảo:** `hermes-agent` `web_extract` (MIT, tối đa 5 URL mỗi lần).

## Nguyên nhân gốc

Router khóa gọi song song cho dòng GPT-6 (`codex.js`, còn ở 9Router 0.6.1) nên luật persona "gọi 2-3 trang CÙNG MỘT LÚC" không làm được: mỗi trang một bước, mỗi bước gửi lại cả hội thoại (4-5 bước, 39-48 giây mỗi lượt tra web). Tool chỉ nhận một URL.

## Thiết kế

- `web_fetch` đổi tham số thành `urls: string[]` (1-5, `z.string().url()`), khử trùng, tải song song (`Promise.all`, mỗi URL vẫn đi chuỗi trực tiếp -> Jina như cũ, chung `abortSignal`).
- Ngân sách chữ: mỗi trang `min(WEB_FETCH_MAX_CHARS, floor(2 * WEB_FETCH_MAX_CHARS / n))` -> 1 trang y như cũ, 5 trang mỗi trang 6000 với mặc định 15000.
- Kết quả: mỗi trang bọc `wrapUntrustedContent` RIÊNG (nonce riêng), nối theo đúng thứ tự URL; trang hỏng thành dòng "Không đọc được <url>..." NGOÀI khối. Hỏng hết -> `ketQuaLoi(...)` (để `tool-loop-guard` thấy).
- Persona: luật "gọi CÙNG MỘT LÚC" đổi thành "gom các trang cần đọc vào MỘT lần gọi web_fetch (tối đa 5 link)"; luật song song chung giữ cho các tool khác.
- Kiểm chỗ khác đọc tham số `url` của web_fetch (trace, `tool-ket-qua-nhay-cam`, `chan-tool-sau-khi-doc-tep`, eval `goiToolItNhat` đếm số lần gọi web_fetch - đổi sang đếm số URL hoặc nới mong đợi).

## File

- Sửa: `src/agent/tools/web-fetch-tool.ts` (tách phần đọc một trang ra file riêng nếu vượt 200 dòng), `src/agent/persona-tool-rules.ts`, eval case bản tin, chỗ đọc input `url`.
- Test mới: `src/agent/tools/web-fetch-tool.test.ts` (tiêm fetch giả qua tham số / module seam).

## Test

- 1 URL: kết quả y như bản cũ (một khối, ngân sách 15000).
- 3 URL, 1 hỏng: 2 khối nonce khác nhau, đúng thứ tự, dòng hỏng nằm ngoài khối, không phải `{ok:false}`.
- Tất cả hỏng -> `loiCuaTool()` nhận ra.
- URL trùng -> tải một lần. 6 URL -> schema từ chối.
- Ngân sách: 5 trang dài -> mỗi khối <= 6000 chữ nội dung.
- Phép phá: bọc chung một khối cho mọi trang -> ca nonce khác nhau đỏ; bỏ chia ngân sách -> ca 5 trang đỏ.

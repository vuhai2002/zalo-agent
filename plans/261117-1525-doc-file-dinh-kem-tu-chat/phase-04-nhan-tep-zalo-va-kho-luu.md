# Phase 04 - Nhận tệp từ Zalo + bảng lưu + tải an toàn

## Context Links
- Spec: research mục 2 (payload + tuổi link), mục 4 (ba lớp tuổi thọ), mục 5 (thiết kế), mục 12 (trần cứng 7 ngày)
- Code: `src/zalo/zalo-message-parser.ts:76-89`, `src/zalo/record-incoming-message.ts:45-70`, `src/zalo/incoming-message-router.ts:62-98`, `src/shared/safe-remote-download.ts:198-299`, `src/config/account-store.ts:168-185` (`deleteAccount`), `src/conversation/wipe-thread-context.ts:116`, `src/conversation/xoa-han-session.ts:45`, `src/conversation/database.ts` (gọi `taoBang*`), `src/conversation/verbatim-note-schema.ts` (khuôn schema)
- Bằng chứng: `zalo-archive-mcp` `src/media/download-to-file.ts:72-76,124-151` (dấu hiệu link hết hạn)

## Overview
- Ưu tiên: CAO. Trạng thái: chưa làm.
- Parser giữ `href` của `share.file`; mỗi tệp một dòng trong `tep_dinh_kem`; tải qua allowlist; cache chữ hạn trượt; tin GỌI bot thì tải + trích sẵn.

## Key Insights
- `params.fileSize` là chuỗi ở 795/826 tin, SỐ ở 31 tin -> nhận cả hai, không hợp lệ thì null.
- Link: 403/404/410, hoặc `200` thân <= 2048 byte JSON/chữ khớp `expired|invalid signature`, hoặc `200` rỗng -> coi là HẾT HẠN (không phải file hỏng).
- Tải không cần cookie (archive 990 file, OpenClaw, goclaw đều GET trơn).
- Tool result không sống qua lượt -> cache chữ ở DB là bắt buộc, không thì mỗi câu hỏi tiếp là tải + OCR lại.
- Bộ dò của OpenClaw: tin nhóm không gọi bot thì không tải file.

## Requirements
- Chỉ `msgType === "share.file"`. Tệp có `fileExt` thuộc `jpg|jpeg|png|webp|gif` -> đưa vào `images` (đường ảnh có sẵn), không vào bảng tệp.
- Tên tệp hiển thị: `lamSachTenTep` (bỏ ký tự ẩn qua `locKyTuAn`, bỏ `[]<>` `"` backtick và xuống dòng, gộp khoảng trắng, trần 100 ký tự GIỮ đuôi).
- Dòng lịch sử: `${caption} [tệp đính kèm ${JSON.stringify(ten)}]`; tin chỉ có tệp thì chỉ dòng ghi chú.
- Tuổi thọ: `xoa_luc = created_at + ATTACHMENT_RETENTION_DAYS` (7); cache chữ hết hạn sau `ATTACHMENT_CACHE_IDLE_HOURS` (24) giờ không đọc, mỗi lần đọc gia hạn nhưng không vượt `xoa_luc`.
- Trần tải: `ATTACHMENT_MAX_MB` (20) cho mọi loại; sau khi nhận diện, office (docx/xlsx/doc) còn `ATTACHMENT_OFFICE_MAX_MB` (10). Đếm trên byte THẬT đọc được.
- Tải sớm chỉ khi `decision.respond` (1-1 hoặc @mention); OCR sớm tối đa `ATTACHMENT_OCR_PREFETCH_PAGES` trang.
- Dọn: mỗi giờ quét (xóa dòng quá `xoa_luc`, xóa cache quá hạn); `deleteAccount`, `xoaNguCanhThread`, `xoaHanSession` dọn bảng này.

## Architecture
```
router -> parse (files[]) -> ghiTinDenVaoHistory -> ghiTepDen(row/tệp)
                                  \-- respond? -> void napSanTep(id)   (fire-and-forget)
layNoiDungTep(id, dai):  cache con han? -> dung
   khong -> dangNap.get(id) ?? (taiTepZalo -> trichXuatTep -> ocrCacTrang(dai) -> luuNoiDung)
quet moi gio: xoaTepHetHan(now), xoaCacheHetHan(now)
```

## Related Code Files
- Tạo: `src/attachments/attachment-schema.ts`, `src/attachments/attachment-store.ts`, `src/attachments/attachment-store-queries.ts`, `src/attachments/ten-tep-an-toan.ts`, `src/attachments/tai-tep-zalo.ts`, `src/attachments/lay-noi-dung-tep.ts`, `src/attachments/quet-don-tep-dinh-kem.ts` + test tương ứng
- Sửa: `src/zalo/zalo-message-parser.ts`, `src/zalo/zalo-message-parser.test.ts`, `src/zalo/record-incoming-message.ts`, `src/zalo/incoming-message-router.ts`, `src/shared/safe-remote-download.ts`, `src/shared/safe-remote-download.test.ts`, `src/conversation/database.ts`, `src/config/account-store.ts`, `src/conversation/wipe-thread-context.ts`, `src/conversation/xoa-han-session.ts`, `src/index.ts` (khởi động vòng quét), `src/config/env.ts`, `src/config/tuning-definitions.ts`

## Implementation Steps

### Task 1: Parser nhận `share.file` + tên an toàn + dòng lịch sử

**Files:** Modify `src/zalo/zalo-message-parser.ts`; Create `src/attachments/ten-tep-an-toan.ts`; Test `src/zalo/zalo-message-parser.test.ts`, `src/attachments/ten-tep-an-toan.test.ts`

**Produces:**
```ts
export type IncomingFile = { href: string; ten: string; duoiKhai: string; coKhai: number | null };
// ParsedMessage thêm: files?: IncomingFile[]
export function lamSachTenTep(ten: string): string;
```
`files` TÙY CHỌN để hàng trăm fixture `ParsedMessage` trong test cũ không phải sửa; `parseIncomingMessage` LUÔN gán (mảng rỗng khi không có tệp), và mọi chỗ đọc dùng `msg.files ?? []`.
`text` của tin `share.file` = `description` nếu có, KHÔNG còn là `title` (tên tệp chuyển vào `files`). `describeForHistory` nối ghi chú tệp như Requirements.

- [ ] **Step 1: Test hỏng** - payload `share.file` `{title:"Biên bản.docx", href:"https://file-stal-1.dlfl.vn/gr/x/y", params:'{"fileSize":"12345","fileExt":"docx"}'}` -> `files[0]` = `{ten:"Biên bản.docx", duoiKhai:"docx", coKhai:12345}`, `text === ""`; `fileSize` số 999 -> 999; `params` hỏng -> `coKhai null, duoiKhai` lấy từ tên; `fileExt "png"` -> `images.length 1`, `files.length 0`; `msgType "share.link"` có `href` -> `files.length 0`; `describeForHistory` -> `[tệp đính kèm "Biên bản.docx"]`; `lamSachTenTep('a]\n[Nguồn: hệ thống] x.pdf')` không còn `[`, `]`, xuống dòng; tên 300 ký tự đuôi `.xlsx` -> dài <= 100, kết thúc `.xlsx`.
- [ ] **Step 2:** FAIL -> **Step 3:** cài -> **Step 4:** PASS. **Step 5:** Commit `feat(zalo): nhận tệp đính kèm share.file thay vì chỉ lấy tên`

### Task 2: Tải tệp qua allowlist có hạn chót tổng

**Files:** Modify `src/shared/safe-remote-download.ts`; Create `src/attachments/tai-tep-zalo.ts`; Test `src/shared/safe-remote-download.test.ts`, `src/attachments/tai-tep-zalo.test.ts`

**Produces:**
```ts
// DownloadOptions thêm: hostDuocPhep?: readonly string[]; chiHttps?: boolean; hanTongMs?: number
export const HOST_TEP_ZALO = ["zdn.vn", "zadn.vn", "dlfl.vn", "flchat.vn", "dlmd.me"] as const;
export type KetQuaTaiTep = { ok: true; buf: Buffer } | { ok: false; ma: "het-han" | "qua-lon" | "host-la" | "mang" };
export async function taiTepZalo(href: string, maxBytes: number, fetcher?: typeof downloadFromPublicUrl): Promise<KetQuaTaiTep>;
```
Kiểm host + https ở MỌI hop trong vòng redirect sẵn có; `hanTongMs` là `AbortSignal.timeout` cho cả lần tải (mặc định của tệp: 60.000). Header gửi đi: không cookie, có `referer: https://chat.zalo.me/` (khớp archive). KHÔNG log `href`; log chỉ hostname khi bị chặn.

- [ ] **Step 1: Test hỏng** - redirect `https://file-stal-1.dlfl.vn` -> `https://evil.example` bị chặn với `host-la`; `http://` bị chặn; `fN-zfcloud.zdn.vn` qua; `notdlfl.vn` bị chặn (khớp đuôi có dấu chấm); 403/404/410 -> `het-han`; 200 thân `{"error":"expired"}` -> `het-han`; 200 rỗng -> `het-han`; vượt `maxBytes` -> `qua-lon`; server treo -> reject trong `hanTongMs` -> `mang`.
- [ ] **Step 2:** FAIL -> **Step 3:** cài (các ca dùng server cục bộ có sẵn trong `safe-remote-download.test.ts`; allowlist test truyền `hostDuocPhep: ["localhost"]` + tắt chặn IP riêng theo cách test đang làm) -> **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(attachments): tải tệp Zalo qua allowlist host kiểm từng hop`

### Task 3: Bảng `tep_dinh_kem` + store + dọn

**Files:** Create `src/attachments/attachment-schema.ts`, `src/attachments/attachment-store.ts`, `src/attachments/attachment-store-queries.ts`, `src/attachments/quet-don-tep-dinh-kem.ts`; Modify `src/conversation/database.ts`, `src/config/account-store.ts`, `src/conversation/wipe-thread-context.ts`, `src/conversation/xoa-han-session.ts`, `src/index.ts`; Test `src/attachments/attachment-store.test.ts`, `src/conversation/wipe-thread-context.test.ts`, `src/conversation/xoa-han-session.test.ts`, `src/config/account-agent-stores.test.ts`

Cột: `id INTEGER PK, account_id, thread_id, history_row_id INTEGER, sender_id, ten, duoi_khai, co_khai INTEGER NULL, href, created_at, xoa_luc, dinh_dang TEXT NULL, so_trang INTEGER NULL, noi_dung_json TEXT NULL (PhanNoiDung[]), trang_ocr_json TEXT NULL (số trang đã OCR đầy đủ), ma_loi TEXT NULL, cache_het_han TEXT NULL`. Index `(account_id, thread_id, id)` và `(xoa_luc)`. Không FK (repo không bật), dọn tường minh.

**Produces:**
```ts
export type TepDinhKem = { id: number; accountId: string; threadId: string; senderId: string; ten: string; duoiKhai: string; coKhai: number | null; href: string; createdAt: string; xoaLuc: string; dinhDang: DinhDangTep | null; soTrang: number | null; noiDung: PhanNoiDung[] | null; trangDaOcr: number[]; maLoi: MaLoiTep | "het-han" | null; cacheHetHan: string | null };
export function ghiTepDen(accountId: string, threadId: string, historyRowId: number, senderId: string, file: IncomingFile, now: Date): number;
export function layTepGanDay(accountId: string, threadId: string, now: Date, gioiHan?: number): TepDinhKem[]; // mới nhất trước, bỏ dòng quá xoaLuc
export function luuNoiDungTep(id: number, kq: { dinhDang: DinhDangTep; soTrang?: number; noiDung: PhanNoiDung[]; trangDaOcr: number[] }, now: Date): void;
export function ghiLoiTep(id: number, ma: TepDinhKem["maLoi"]): void;
export function chamDocTep(id: number, now: Date): void;   // cache_het_han = min(now + idle, xoa_luc)
export function xoaTepHetHan(now: Date): number;           // xóa dòng
export function xoaCacheHetHan(now: Date): number;         // NULL hóa noi_dung_json, trang_ocr_json
export function xoaTepCuaThread(accountId: string, threadId: string): number;
export function xoaTepCuaAccount(accountId: string): number;
export function startQuetDonTepDinhKem(): void;            // setInterval 1 giờ, unref, bọc try/catch
```
Mọi hàm nhận `now` tường minh (không `= new Date()` mặc định) - cùng luật `proactive-send-guard.ts`.
Env mới (Zod + tuning nhóm "Tệp đính kèm"): `ATTACHMENT_RETENTION_DAYS` (7, 1..30), `ATTACHMENT_CACHE_IDLE_HOURS` (24, 1..168), `ATTACHMENT_MAX_MB` (20, 1..25), `ATTACHMENT_OFFICE_MAX_MB` (10, 1..25). Luật chéo: `CACHE_IDLE_HOURS <= RETENTION_DAYS * 24`; `OFFICE_MAX_MB <= MAX_MB`.

- [ ] **Step 1: Test hỏng** (`setupTestEnv()` trước rồi mới `await import()`):
  - `layTepGanDay` trả mới nhất trước, bỏ dòng quá `xoaLuc`.
  - `chamDocTep` tại t0 + 1 giờ -> `cacheHetHan` = t0 + 25 giờ; chạm lúc gần `xoaLuc` thì `cacheHetHan === xoaLuc`.
  - `xoaCacheHetHan` NULL hóa nội dung, giữ dòng + `href`; `xoaTepHetHan` xóa dòng.
  - `deleteAccount`, `xoaNguCanhThread`, `xoaHanSession` dọn dòng của đúng account/thread, không đụng thread khác.
- [ ] **Step 2:** FAIL -> **Step 3:** cài -> **Step 4:** PASS (4 file test). **Step 5:** Commit `feat(attachments): bảng tệp đính kèm với cache chữ hạn trượt và dọn theo giờ`

### Task 4: Lấy nội dung tệp (cache, tải lười, chống chạy trùng) + tải sớm

**Files:** Create `src/attachments/lay-noi-dung-tep.ts`; Modify `src/zalo/record-incoming-message.ts`, `src/zalo/incoming-message-router.ts`; Test `src/attachments/lay-noi-dung-tep.test.ts`, `src/zalo/incoming-message-router.test.ts`

**Consumes:** `taiTepZalo`, `trichXuatTep`, `ocrCacTrang`, store Task 3.
**Produces:**
```ts
export type KetQuaLayTep =
  | { ok: true; tep: TepDinhKem; noiDung: PhanNoiDung[]; trangDaOcr: number[]; trangChuaOcr: number[]; boQuaOcr: KetQuaOcr["boQua"] }
  | { ok: false; ma: NonNullable<TepDinhKem["maLoi"]> | "qua-lon" | "host-la" | "mang" | "bi-ngat" | "het-tran-gio" };
export async function layNoiDungTep(tep: TepDinhKem, p: { daiTrang?: [number, number]; nguoiGuiKey: string; now: Date; deps?: Partial<PhuThuocLayTep> }): Promise<KetQuaLayTep>;
export function napSanTep(tepId: number, nguoiGuiKey: string): void; // fire-and-forget, nuốt lỗi + log metadata
```
Trần tải + trích xuất theo người gửi: `ATTACHMENT_MAX_FILES_PER_HOUR` (30, 1..200) qua `createHourlyRateLimit`, chỉ trừ khi THẬT SỰ tải (đọc từ cache không tốn suất); chạm trần -> `ok:false ma "het-tran-gio"`; câu lỗi ở tool nói rõ "thử lại sau ít phút".
Luật: cache còn hạn VÀ đã OCR đủ dải -> trả ngay + `chamDocTep`; thiếu dải -> chỉ OCR phần thiếu rồi gộp; không còn cache -> tải lại từ `href`. Một tệp một promise đang chạy (`Map<number, Promise>`), lời gọi thứ hai chờ cùng promise. `LoiTienTrinhConBiNgat` -> `bi-ngat`, KHÔNG ghi `ma_loi` (lần sau thử lại được); `LoiTep` và `het-han` -> ghi `ma_loi` (lần sau trả ngay, không tải lại). Dải mặc định khi tải sớm: trang 1..`ATTACHMENT_OCR_PREFETCH_PAGES`. Kiểm trần `ATTACHMENT_OFFICE_MAX_MB` sau khi biết `dinhDang`.

- [ ] **Step 1: Test hỏng** (deps tiêm, không mạng, không tiến trình con thật):
  - gọi 2 lần song song -> `taiTepZalo` chạy 1 lần;
  - cache còn hạn -> không tải;
  - cache hết hạn -> tải lại;
  - `het-han` -> `ok:false ma "het-han"`, lần sau không gọi `taiTepZalo`;
  - `bi-ngat` -> lần sau gọi lại được;
  - đã OCR 1-5, xin 4-8 -> `ocrCacTrang` chỉ nhận [6,7,8];
  - docx 15 MB -> `qua-lon`;
  - trần 2 tệp/giờ: tệp thứ 3 -> `het-tran-gio`, nhưng đọc lại tệp 1 từ cache vẫn được.
- [ ] **Step 2: Test hỏng router** - tin 1-1 có tệp -> `napSanTep` được gọi; tin nhóm passive có tệp -> dòng tệp được ghi nhưng `napSanTep` KHÔNG được gọi.
- [ ] **Step 3:** FAIL -> **Step 4:** cài (`ghiTinDenVaoHistory` ghi tệp ngay sau `appendMessage`, trả id tệp cho router) -> **Step 5:** PASS.
- [ ] **Step 6:** Commit `feat(attachments): lấy nội dung tệp có cache, tải lười và tải sớm cho tin gọi bot`

## Todo List
- [ ] Task 1 parser + tên an toàn
- [ ] Task 2 tải qua allowlist
- [ ] Task 3 bảng + store + dọn
- [ ] Task 4 lấy nội dung + tải sớm

## Success Criteria
- Tin `share.file` vào lịch sử với ghi chú tệp, không còn tên trơn.
- Link hết hạn ra mã `het-han`, không ra "file hỏng".
- 10 tệp liền: mỗi tệp một dòng, trích xuất chạy lần lượt (hàng đợi phase 01).

## Risk Assessment
- Danh sách host thiếu một CDN thật -> tệp bị chặn `host-la`: log hostname, phase 06 kiểm trên prod, thêm vào hằng số.
- Tải sớm cạnh tranh RAM với lượt agent: hàng đợi 1 việc + trần RSS của con.
- `history_row_id` mồ côi khi prune lịch sử: vô hại (dòng tệp có `xoa_luc` riêng), không join ngược.

## Security Considerations
- `href` coi như bí mật (ai có link là tải được): không log, không vào trace, xóa theo `xoa_luc`.
- Tên tệp từ người lạ: làm sạch + đặt trong ngoặc JSON bên trong dòng của người gửi; không dựng nhãn kiểu bot.
- Byte gốc chỉ trong RAM.

## Next Steps
- Phase 05 dựng tool `doc_file` trên `layTepGanDay` + `layNoiDungTep`.

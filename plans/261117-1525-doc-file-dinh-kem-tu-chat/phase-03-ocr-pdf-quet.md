# Phase 03 - OCR PDF quét

## Context Links
- Spec: research mục 7 (OCR), mục 12 (file quét vài chục trang)
- Code có sẵn: `src/agent/vision-sidecar.ts` (`SidecarCaller`, `DESCRIBE_MAX_TOKENS = 2048`, `chayStream`), `src/config/runtime-vision-settings.ts`, `src/shared/hourly-rate-limit.ts:55`
- Prod: sidecar `cx/gpt-6.1-terra` qua 9Router; ảnh gửi dạng part `file` + `mediaType image/*` đã chạy được hôm nay.

## Overview
- Ưu tiên: CAO (user chốt làm ngay đợt này). Trạng thái: chưa làm.
- Phân loại từng trang PDF; trang không có lớp chữ được render JPEG trong tiến trình con, rồi vision sidecar chép chữ ở tiến trình cha (con không gọi mạng).

## Key Insights
- Gửi PDF thẳng cho model không được: 9Router v0.5.116 biến part `file` thành chữ JSON trên đường `cx/*`.
- `@napi-rs/canvas` không được chạy trong worker thread (maintainer, issue #377/#988) -> chạy trong tiến trình con của phase 01.
- Cạnh dài ~2000 px (scale ~2) là đủ; to hơn bị model thu nhỏ. Khoảng 2.400 token vào/trang (GPT detail high) - phải đo lại ở phase 06.
- Trần output mô tả ảnh 2048 token sẽ cắt cụt sao kê dày -> OCR có trần riêng.

## Requirements
- Phân loại trang: chữ thấy được >= 30 ký tự -> `chu`; không thì lớp chữ ẩn >= 30 ký tự -> dùng lớp ẩn; không thì độ phủ ảnh > 0,5 -> `ocr`; còn lại -> `trong`.
- OCR theo DẢI trang được yêu cầu; mặc định khi tải sớm là `ATTACHMENT_OCR_PREFETCH_PAGES` (5); tối đa `ATTACHMENT_OCR_MAX_PAGES_PER_FILE` (50).
- Trần theo người gửi: `ATTACHMENT_OCR_MAX_PAGES_PER_HOUR` (60) - dùng lại `createHourlyRateLimit` có sẵn (đếm theo GIỜ thay vì theo ngày như đã nói lúc trao đổi: tái dùng cơ chế sẵn có, cùng mục đích chặn dội file).
- Vision chạy song song `ATTACHMENT_OCR_CONCURRENCY` (2) trang mỗi lúc.
- Trang bị cắt vì chạm trần output: vẫn trả chữ nhưng đánh dấu `cut: true`, KHÔNG cache như bản đầy đủ.
- Sidecar chưa cấu hình: trang cần OCR trả cảnh báo "chưa bật model đọc ảnh", không lỗi cả file.

## Architecture
```
cha: ocrCacTrang(buf, dai, nguoiGui)
  kiem tran gio (rate limit) -> xepHangTrichXuat(chayTienTrinhCon(attachment-extract-child, {lenh:"render", trang}))
     con: getDocumentProxy -> moi trang: renderPageAsImage(jpeg, ~2000px) -> cleanup
  <- [{so, jpeg}] -> chepChuTrang(anh) x2 song song -> [{so, chu, cut}]
```

## Related Code Files
- Tạo: `src/attachments/phan-loai-trang-pdf.ts`, `src/attachments/render-trang-pdf.ts`, `src/attachments/ocr-cac-trang.ts`, `src/agent/vision-ocr-page.ts` + test tương ứng
- Sửa: `src/agent/vision-sidecar.ts` (caller nhận `maxOutputTokens`), `src/attachments/attachment-extract-child.ts` (lệnh `render`, `trangCanOcr`), `src/attachments/trich-xuat-tep.ts`, `src/knowledge/extract-pdf-text.ts` (dùng `inspectPages`), `package.json` (+`@napi-rs/canvas@1.1.1`, CMap - xem Task 1), `src/config/env.ts`, `src/config/tuning-definitions.ts`

## Implementation Steps

### Task 1: Phụ thuộc render + CMap

**Files:** Modify `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` (chỉ nếu pnpm báo ignored build)

- [ ] **Step 1:** `pnpm add @napi-rs/canvas@1.1.1`. Kiểm `pnpm install` không báo `ERR_PNPM_IGNORED_BUILDS` (gói không có script cài theo research; nếu báo thì thêm `allowBuilds` đúng tên gói).
- [ ] **Step 2:** CMap cho PDF chữ Hàn/Trung/Nhật: thử PDF chữ tiếng Hàn không có ToUnicode (tự tạo bằng Word "Save as PDF" với font Hàn, lưu `src/attachments/fixtures/mau-tieng-han.pdf`) qua `docTrangPdf`. Ra rỗng -> `pnpm add pdfjs-dist@<đúng bản pdf.js mà unpdf 2.x đóng gói>` để unpdf tự nối CMap; ra đúng chữ -> KHÔNG thêm gói (ghi lại kết quả đo vào phase 06).
- [ ] **Step 3:** `pnpm typecheck`. Commit `chore(deps): thêm @napi-rs/canvas để render trang PDF`

### Task 2: Phân loại trang

**Files:** Create `src/attachments/phan-loai-trang-pdf.ts`; Test `src/attachments/phan-loai-trang-pdf.test.ts`

**Produces:** `export type ThongTinTrang = { so: number; doDaiChu: number; doDaiChuAn: number; doPhuAnh: number }`; `export function phanLoaiTrang(t: ThongTinTrang): "chu" | "lop-an" | "ocr" | "trong"`; hằng `NGUONG_KY_TU_TRANG = 30`, `NGUONG_PHU_ANH = 0.5`.

- [ ] **Step 1: Test hỏng** - bảng: (200,0,0.1) chu; (5,0,0.9) ocr; (5,400,0.9) lop-an; (29,0,0.4) trong; (30,0,0.9) chu; chỉ số trang "3" (1 ký tự) + phủ ảnh 0.95 -> ocr.
- [ ] **Step 2:** FAIL -> **Step 3:** cài -> **Step 4:** PASS. **Step 5:** Commit `feat(attachments): phân loại trang PDF cần OCR`

### Task 3: Render trang trong tiến trình con

**Files:** Create `src/attachments/render-trang-pdf.ts`; Modify `src/attachments/attachment-extract-child.ts`, `src/attachments/trich-xuat-tep.ts`, `src/knowledge/extract-pdf-text.ts`; Test `src/attachments/render-trang-pdf.test.ts`, `src/attachments/trich-xuat-tep.test.ts`

**Produces:**
```ts
export async function renderTrangJpeg(buf: Buffer, soTrang: number[], p: { canhDaiPx: number; chatLuong: number }): Promise<{ so: number; jpeg: Uint8Array }[]>;
// trich-xuat-tep.ts thêm:
export async function renderTrangCanOcr(buf: Buffer, soTrang: number[], tran: TranTienTrinhCon): Promise<{ so: number; jpeg: Uint8Array }[]>;
```
- `docTrangPdf` (phase 01) dùng `inspectPages` của unpdf 2.x; `KetQuaDocPdf` thêm trường `thongTin: ThongTinTrang[]` (một phần tử mỗi trang đã đọc) và `TrangPdf` thêm `chuAn: string` (chữ lớp ẩn); `trichXuatTep` đổ `trangCanOcr` = các trang `phanLoaiTrang === "ocr"`; trang `lop-an` lấy chữ lớp ẩn.
- Render: `renderPageAsImage(..., { canvasImport: () => import("@napi-rs/canvas"), format: "jpeg" })` với scale tính từ cạnh dài trang để ra ~`canhDaiPx` (2000), `chatLuong` 0,85; `page.cleanup()` sau mỗi trang; một trang mỗi lúc.

- [ ] **Step 1: Test hỏng** - PDF dựng trong test có 1 trang chữ + 1 trang chỉ có ảnh (nhúng JPEG): `trichXuatTep` -> `trangCanOcr` = [2]; `renderTrangCanOcr(buf,[2])` trả 1 ảnh bắt đầu bằng byte `FF D8`, cạnh dài trong [1900, 2100] (đọc bằng `readImageSize`).
- [ ] **Step 2:** Thêm fixture scan đen trắng CCITT G4 (`src/attachments/fixtures/mau-quet-ccitt.pdf`, < 100 KB, nội dung tự soạn) -> ảnh render KHÔNG trắng toàn bộ (tỉ lệ điểm ảnh tối > 1%). Đây là ca unpdf 1.9.1 hỏng. Tạo fixture: ảnh chữ đen trắng -> TIFF nén Group 4 -> PDF (vd Pillow `save(compression="group4")` + `img2pdf`, chạy NGOÀI repo trong scratchpad). Máy không có công cụ thì nhờ user một bản quét đen trắng đã che dữ liệu; không có cả hai thì ghi rõ trong phase 06 là chưa kiểm CCITT.
- [ ] **Step 3:** FAIL -> **Step 4:** cài -> **Step 5:** PASS (`npx tsx --test` cả hai file).
- [ ] **Step 6:** Commit `feat(attachments): render trang PDF quét thành JPEG trong tiến trình con`

### Task 4: Vision chép chữ một trang

**Files:** Create `src/agent/vision-ocr-page.ts`; Modify `src/agent/vision-sidecar.ts`; Test `src/agent/vision-ocr-page.test.ts`, `src/agent/vision-sidecar.test.ts`

**Produces:** `export async function chepChuTrang(anh: SidecarImage, p: { maxOutputTokens: number }, call?: SidecarCaller): Promise<SidecarResult | null>` - null khi sidecar chưa cấu hình hoặc lỗi (không ném). `SidecarCaller` thêm tham số thứ 4 tùy chọn `maxOutputTokens?: number` (mặc định `DESCRIBE_MAX_TOKENS` như cũ).
Prompt cố định (copy chính xác):
```
Chép lại NGUYÊN VĂN toàn bộ chữ trong ảnh trang tài liệu này, theo đúng thứ tự đọc. Giữ nguyên ngôn ngữ gốc, KHÔNG dịch, KHÔNG tóm tắt, KHÔNG thêm lời bình. Bảng thì chép thành từng dòng, các ô cách nhau bằng " | ". Chữ không đọc được thì ghi [không rõ]. Trang không có chữ thì trả đúng một dòng: [trang trống]
```
Env mới: `ATTACHMENT_OCR_MAX_OUTPUT_TOKENS` (Zod `.min(1024).max(16000).default(6000)`).

- [ ] **Step 1: Test hỏng** - caller giả ghi lại tham số: nhận đúng prompt trên + `maxOutputTokens === 6000`; caller trả `finishReason length` -> `cut: true` (qua `truncated`); caller ném -> `null`; `vision-sidecar.test.ts` cũ vẫn xanh (mô tả ảnh vẫn 2048).
- [ ] **Step 2:** FAIL -> **Step 3:** cài -> **Step 4:** PASS. **Step 5:** Commit `feat(vision): chép chữ trang tài liệu với trần output riêng`

### Task 5: Điều phối OCR nhiều trang

**Files:** Create `src/attachments/ocr-cac-trang.ts`; Modify `src/config/env.ts`, `src/config/tuning-definitions.ts`; Test `src/attachments/ocr-cac-trang.test.ts`

**Consumes:** `renderTrangCanOcr`, `chepChuTrang`, `createHourlyRateLimit`.
**Produces:**
```ts
export type TrangOcr = { so: number; chu: string; cut: boolean };
export type KetQuaOcr = { trang: TrangOcr[]; boQua: { so: number; lyDo: "chua-cau-hinh" | "loi" | "het-tran-gio" }[] };
export async function ocrCacTrang(buf: Buffer, soTrang: number[], p: { nguoiGuiKey: string; deps?: Partial<PhuThuocOcr> }): Promise<KetQuaOcr>;
```
Env mới (Zod + tuning, nhóm mới "Tệp đính kèm"): `ATTACHMENT_OCR_PREFETCH_PAGES` (5, min 0 max 20), `ATTACHMENT_OCR_MAX_PAGES_PER_FILE` (50, max 150), `ATTACHMENT_OCR_MAX_PAGES_PER_HOUR` (60), `ATTACHMENT_OCR_CONCURRENCY` (2, min 1 max 4). Luật chéo trong nhóm `LUAT_CHEO`: `PREFETCH <= MAX_PAGES_PER_FILE`.
Trần giờ trừ theo số trang THẬT gửi đi vision; trang lỗi hoàn suất (cùng triết lý `hoanSuatVideo`).

- [ ] **Step 1: Test hỏng** (deps tiêm, không mạng): 7 trang, trần giờ 5 -> 5 trang OCR, 2 trang `het-tran-gio`; `chepChuTrang` null -> `chua-cau-hinh`; một trang ném -> `loi` và suất được hoàn (gọi lại ngay trong giờ vẫn còn đủ suất); song song không quá 2 (đếm đồng thời bằng bộ đếm trong caller giả); kết quả sắp theo `so`.
- [ ] **Step 2:** FAIL -> **Step 3:** cài -> **Step 4:** PASS. `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat(attachments): OCR nhiều trang có trần theo giờ và song song`

## Todo List
- [ ] Task 1 phụ thuộc render + CMap
- [ ] Task 2 phân loại trang
- [ ] Task 3 render JPEG trong tiến trình con
- [ ] Task 4 vision chép chữ
- [ ] Task 5 điều phối OCR

## Success Criteria
- PDF quét CCITT ra ảnh có nội dung; sidecar chép chữ được (đo thật ở phase 06).
- Một người không vượt quá trần trang OCR mỗi giờ; trang lỗi không tốn suất.

## Risk Assessment
- Prompt OCR bị model "tóm tắt" thay vì chép: phase 06 đo trên mẫu thật, chỉnh prompt trước khi mở cho người dùng.
- 9Router có thể không chuyển `detail`/cỡ ảnh như kỳ vọng -> đo token thật ở phase 06.
- RSS render trang 600 dpi ~300 MB (ước lượng) -> trần `EXTRACT_MAX_RSS_MB` của phase 01 giết con; trả trang đó vào `boQua` `loi`, không sập.

## Security Considerations
- Chữ OCR là nội dung người lạ: chỉ đi qua `wrapUntrustedContent` ở tool (phase 05), không vào `messages`.
- Con render không có mạng; ảnh JPEG chỉ nằm trong RAM rồi gửi sidecar.

## Next Steps
- Phase 04 cache kết quả OCR theo trang.

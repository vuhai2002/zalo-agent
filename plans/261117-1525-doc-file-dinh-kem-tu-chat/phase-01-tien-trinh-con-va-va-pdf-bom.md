# Phase 01 - Bộ chạy tiến trình con + vá PDF bom + nâng unpdf 2.x

## Context Links
- Spec: `reports/research-nhu-cau-va-huong-doc-file-dinh-kem.md` mục 7 (unpdf 2.x), mục 8 (PoC)
- Code hiện tại: `src/knowledge/chay-trich-xuat-tach-luong.ts` (worker + `resourceLimits`), `src/knowledge/kb-extract-worker.ts`, `src/knowledge/kb-ingest-worker.ts:66-72`, `src/knowledge/extract-pdf-text.ts`
- PoC: `reports/poc/poc-pdf-flate.mjs` (PDF 128 KB -> 385 MB buffer, đã đo lại), `reports/poc/poc-in-worker.cjs`

## Overview
- Ưu tiên: CAO (vá lỗ đang có ở Kho tri thức + nền cho mọi phase sau).
- Trạng thái: chưa làm.
- Thay worker thread bằng tiến trình con có canh RSS cho MỌI trích xuất file. Đọc PDF theo từng trang có trần. Nâng unpdf lên 2.x.

## Key Insights
- `resourceLimits` của worker chỉ chặn heap JS; bom Flate trong PDF cấp phát ArrayBuffer ngoài heap -> container 768 MB chết. V8 vượt heap trong worker còn `abort()` CẢ tiến trình (exit 134).
- Tiến trình con: `kill("SIGKILL")` luôn an toàn; RSS của con đo được từ cha qua `/proc/<pid>/statm` trên Linux (prod). Trên Windows (dev) không có `/proc` -> con tự báo RSS định kỳ (best effort, chỉ để dev chạy được).
- unpdf 2.x: chỉ ESM, đòi Node >= 24, `renderPageAsImage` trả `Uint8Array`, có `inspectPages`; giải mã được CCITT/JBIG2/JPX (1.9.1 thì không).

## Requirements
- Chức năng: `trichXuatTachLuong` (Kho tri thức) giữ nguyên hợp đồng (`KetQuaTrichXuat`, `LoiTrichXuatBiNgatGiuaChung`) nhưng chạy trong tiến trình con.
- Phi chức năng: PDF bom không làm RSS tiến trình CHA tăng quá vài MB; con vượt `tranRssMb` bị giết trong <= 100 ms sau lần đo vượt.

## Architecture
```
cha: chayTienTrinhCon({script, duLieu, tran})
  fork(script, execArgv + --max-old-space-size) --IPC advanced--> con
  setInterval 25ms: docRssMb(pid) > tranRssMb -> SIGKILL, reject vuot-ram
  setTimeout hanMs -> SIGKILL, reject het-gio
con: process.once("message") -> chạy -> process.send({ok, ketQua|loi, ma?}) -> exit
```

## Related Code Files
- Tạo: `src/shared/chay-tien-trinh-con-co-tran.ts`, `src/shared/doc-rss-tien-trinh.ts`, `src/shared/chay-tien-trinh-con-co-tran.test.ts`, `src/shared/fixtures/tien-trinh-con-thu-nghiem.ts`, `src/knowledge/fixtures/tao-pdf-bom-flate.ts`, `src/shared/hang-doi-trich-xuat.ts`, `src/shared/hang-doi-trich-xuat.test.ts`
- Sửa: `src/knowledge/chay-trich-xuat-tach-luong.ts`, `src/knowledge/kb-extract-worker.ts` -> đổi tên `src/knowledge/kb-extract-child.ts`, `src/knowledge/extract-pdf-text.ts`, `src/knowledge/kb-ingest-worker.ts`, `src/config/env.ts`, `src/config/tuning-definitions.ts`, `package.json`
- Test sửa: `src/knowledge/chay-trich-xuat-tach-luong.test.ts`, `src/knowledge/extract-pdf-text.test.ts`

## Implementation Steps

### Task 1: Nâng unpdf 1.9.1 -> 2.x

**Files:** Modify `package.json` (`engines.node` -> `">=24"`, `unpdf`), `pnpm-lock.yaml`; Test `src/knowledge/extract-pdf-text.test.ts`

- [ ] **Step 1:** Đọc release notes unpdf từ 1.9.1 tới bản 2.x mới nhất qua được `minimumReleaseAge` (2.0.0 ra 2026-10-28, 2.2.1 ra 2026-11-15). Ghi lại breaking change đụng tới `getDocumentProxy`/`extractText`.
- [ ] **Step 2:** `pnpm add unpdf@^2` rồi đổi `engines.node` thành `">=24"`.
- [ ] **Step 3:** `npx tsx --test src/knowledge/extract-pdf-text.test.ts` -> PASS (bản cũ còn chạy được theo research). Hỏng thì sửa chỗ gọi, không sửa test.
- [ ] **Step 4:** `pnpm typecheck` -> 0 lỗi.
- [ ] **Step 5:** Commit `chore(deps): nâng unpdf lên 2.x, yêu cầu Node 24`

### Task 2: Bộ chạy tiến trình con có trần

**Files:** Create `src/shared/chay-tien-trinh-con-co-tran.ts`, `src/shared/doc-rss-tien-trinh.ts`, `src/shared/fixtures/tien-trinh-con-thu-nghiem.ts`; Test `src/shared/chay-tien-trinh-con-co-tran.test.ts`

**Interfaces - Produces:**
```ts
export type TranTienTrinhCon = { hanMs: number; tranRssMb: number; tranHeapMb: number };
export type LyDoNgat = "het-gio" | "vuot-ram" | "chet-bat-thuong";
export class LoiTienTrinhConBiNgat extends Error { readonly lyDo: LyDoNgat }
/** Lỗi do CHÍNH con báo về (file hỏng, mật khẩu...) - mang mã có kiểu, không so chữ */
export class LoiTuTienTrinhCon extends Error { readonly ma: string }
export function chayTienTrinhCon<V, R>(p: {
  script: URL; duLieu: V; tran: TranTienTrinhCon;
  docRssMb?: (pid: number) => number | null;   // tiêm cho test; mặc định docRssTuProc
}): Promise<R>;
// con dùng:
export function phucVuTienTrinhCon<V, R>(xuLy: (duLieu: V) => Promise<R>): void;
// doc-rss-tien-trinh.ts:
export function docRssTuProc(pid: number): number | null; // null khi không có /proc
```
Giao thức IPC (`serialization: "advanced"` để chở `Buffer`/`Uint8Array`): cha gửi `{ duLieu }`; con trả `{ ok: true, ketQua }` | `{ ok: false, ma, loi }` | `{ rssMb }` (nhịp tự báo 50 ms, chỉ dùng khi `docRssMb` trả null). `stdio` của con: `["ignore", "ignore", "pipe", "ipc"]`, cha chỉ giữ 2 KB cuối stderr để log lý do chết, KHÔNG log nội dung file.

Đường dẫn script: dev chạy bằng `tsx` (nguồn `.ts`), prod chạy `dist` (`.js`). Hàm `urlScriptCon(tenGoc: string, importMetaUrl: string): URL` chọn đuôi theo đuôi của `importMetaUrl`. `execArgv` = `process.execArgv` (giữ loader tsx) bỏ mọi `--max-old-space-size` cũ, thêm `--max-old-space-size=${tranHeapMb}`.

- [ ] **Step 1: Viết test hỏng** - fixture con nhận lệnh `{ lenh: "tra-ve" | "lap-vo-han" | "cap-phat-ngoai-heap" | "nem-loi" | "thoat-im" , mb?: number }`:
  - `tra-ve` -> resolve đúng giá trị.
  - `lap-vo-han`, `hanMs: 500` -> reject `LoiTienTrinhConBiNgat` với `lyDo === "het-gio"`, trong < 1500 ms.
  - `cap-phat-ngoai-heap` 200 MB (cấp theo khúc 10 MB, mỗi khúc `await setImmediate`), `tranRssMb: 128` -> `lyDo === "vuot-ram"`; `process.memoryUsage().rss` của CHA tăng < 50 MB.
  - `nem-loi` -> reject `LoiTuTienTrinhCon` có `ma` đúng mã con gửi, KHÔNG phải `LoiTienTrinhConBiNgat`.
  - `thoat-im` (con `process.exit(0)` không gửi gì) -> `lyDo === "chet-bat-thuong"`.
  - Không settle hai lần: sau resolve, sự kiện `exit` không làm gì.
- [ ] **Step 2:** `npx tsx --test src/shared/chay-tien-trinh-con-co-tran.test.ts` -> FAIL (module chưa có).
- [ ] **Step 3:** Cài đặt theo Interfaces. Timer `unref()`; dọn interval + timer ở MỌI đường settle.
- [ ] **Step 4:** Chạy lại -> PASS.
- [ ] **Step 5:** Commit `feat(shared): bộ chạy tiến trình con có trần thời gian và RSS`

### Task 3: Hàng đợi trích xuất dùng chung (1 việc mỗi lúc)

**Files:** Create `src/shared/hang-doi-trich-xuat.ts`; Test `src/shared/hang-doi-trich-xuat.test.ts`

**Interfaces - Produces:** `export function xepHangTrichXuat<T>(viec: () => Promise<T>): Promise<T>`; `export function trangThaiHangDoiTrichXuat(): { dangChay: number; dangCho: number }`; `export function resetHangDoiTrichXuat(): void` (chỉ cho test). Trần song song cố định 1 (container 768 MB không đủ cho hai con cùng phình). Cùng khuôn `src/video/hang-doi-tai-video.ts:76`.

- [ ] **Step 1: Test hỏng** - 3 việc xếp liên tiếp: việc 2 chỉ bắt đầu sau khi việc 1 settle (kể cả việc 1 reject); thứ tự hoàn thành 1,2,3; dùng `doiChoDenKhi`, không `sleep`.
- [ ] **Step 2:** Chạy -> FAIL. **Step 3:** cài đặt. **Step 4:** chạy -> PASS.
- [ ] **Step 5:** Commit `feat(shared): hàng đợi trích xuất tài liệu một việc mỗi lúc`

### Task 4: Đọc PDF theo trang có trần + chuyển Kho tri thức sang tiến trình con

**Files:** Modify `src/knowledge/extract-pdf-text.ts`, `src/knowledge/chay-trich-xuat-tach-luong.ts`, rename `src/knowledge/kb-extract-worker.ts` -> `src/knowledge/kb-extract-child.ts`, `src/knowledge/kb-ingest-worker.ts`, `src/config/env.ts`, `src/config/tuning-definitions.ts`; Create `src/knowledge/fixtures/tao-pdf-bom-flate.ts`; Test `src/knowledge/extract-pdf-text.test.ts`, `src/knowledge/chay-trich-xuat-tach-luong.test.ts`

**Interfaces - Produces:**
```ts
// extract-pdf-text.ts
export type TrangPdf = { so: number; chu: string };
export type KetQuaDocPdf = { soTrang: number; trang: TrangPdf[]; catBot: boolean };
export async function docTrangPdf(buf: Buffer, tran: { tranTrang: number; tranKyTu: number }): Promise<KetQuaDocPdf>;
export async function extractPdfText(buf: Buffer): Promise<string>; // giữ chữ ký, dựng trên docTrangPdf
// fixtures/tao-pdf-bom-flate.ts (chỉ test)
export function taoPdfBomFlate(mbSauGiaiNen: number): Buffer;
```
- `docTrangPdf`: `getDocumentProxy(..., { maxImageSize: 16_777_216, enableXfa: false })`, kiểm `numPages` trước, đọc `getTextContent` từng trang, `page.cleanup()` sau mỗi trang, dừng khi đủ `tranKyTu` hoặc `tranTrang` (đặt `catBot: true`).
- Env mới: `EXTRACT_MAX_RSS_MB` (Zod `.min(128).max(600).default(320)`) + mục trong `tuning-definitions.ts` (nhóm cùng `KB_EXTRACT_MAX_RAM_MB`, hint: "Trần bộ nhớ của tiến trình đọc tài liệu. Vượt mức này tiến trình bị dừng ngay để bot không sập"). `KB_EXTRACT_MAX_RAM_MB` đổi nghĩa thành trần HEAP của tiến trình con (giữ tên để cấu hình cũ trên DB không hỏng).

- [ ] **Step 1: Test hỏng (PDF bom)** trong `chay-trich-xuat-tach-luong.test.ts`: `trichXuatTachLuong({ buf: taoPdfBomFlate(256), dinhDang: "pdf", ..., tranRssMb: 160 })` reject `LoiTrichXuatBiNgatGiuaChung`; RSS cha tăng < 50 MB.
- [ ] **Step 2: Test hỏng (trần trang)** trong `extract-pdf-text.test.ts`: PDF 5 trang (dựng bằng helper có sẵn trong file test), `tranTrang: 2` -> `trang.length === 2`, `catBot === true`, `soTrang === 5`.
- [ ] **Step 3:** Chạy cả hai file -> FAIL.
- [ ] **Step 4:** Cài `docTrangPdf`; viết lại `trichXuatTachLuong` trên `chayTienTrinhCon` + `xepHangTrichXuat`, đổi `LoiTienTrinhConBiNgat` thành `LoiTrichXuatBiNgatGiuaChung` (giữ hợp đồng cho `kb-ingest-worker.ts`); `kb-extract-child.ts` dùng `phucVuTienTrinhCon`. Bỏ `transferList`/`arrayBufferRiengDeTransfer` (IPC advanced tự sao chép). Thêm tham số `tranRssMb` truyền từ `getTuning("EXTRACT_MAX_RSS_MB")`.
- [ ] **Step 5:** Chạy `extract-pdf-text.test.ts`, `chay-trich-xuat-tach-luong.test.ts`, `src/knowledge/kb-ingest-worker*.test.ts` (nếu có), `src/config/kb-extract-timeout-boot-guard.test.ts` -> PASS. `pnpm typecheck` -> 0 lỗi.
- [ ] **Step 6:** Commit `fix(knowledge): trích xuất tài liệu chạy trong tiến trình con có trần RSS`

## Todo List
- [ ] Task 1 unpdf 2.x
- [ ] Task 2 bộ chạy tiến trình con
- [ ] Task 3 hàng đợi 1 việc
- [ ] Task 4 PDF theo trang + Kho tri thức sang tiến trình con

## Success Criteria
- PDF bom 256 MB sau giải nén: bị giết, tiến trình cha sống, RSS cha gần như không đổi.
- Mọi test Kho tri thức hiện có vẫn xanh.

## Risk Assessment
- `fork` dưới `tsx` không resolve được entry `.ts` -> `urlScriptCon` + test chạy thật dưới `tsx` bắt ngay ở Task 2.
- Khởi động con tốn ~50 MB RSS, ~100 ms (ước lượng) - đo ở phase 06.
- Bước nhảy RSS giữa hai lần đo 25 ms: đo được ~1 MB/ms ở PoC -> vượt trần thêm ~25 MB, chấp nhận được với trần 320 MB.

## Security Considerations
- Con không mở SQLite, không gọi mạng, không đọc env bí mật: truyền `env` tối thiểu (`PATH`, `NODE_ENV`) khi `fork`, cùng tinh thần `envToiThieu` của yt-dlp.
- Script con và MỌI module nó import phải THUẦN: không import `src/config/env.ts` (thiếu `CREDENTIALS_ENCRYPTION_KEY` trong env tối thiểu là con chết ngay lúc nạp), không import `src/conversation/database.ts`. Tham số (trần, timeout) đi qua `duLieu`. Cùng bất biến `kb-extract-worker.ts` đang giữ.
- Không log nội dung file từ stderr của con.

## Next Steps
- Phase 02 dùng `chayTienTrinhCon` + `xepHangTrichXuat` cho tệp chat.

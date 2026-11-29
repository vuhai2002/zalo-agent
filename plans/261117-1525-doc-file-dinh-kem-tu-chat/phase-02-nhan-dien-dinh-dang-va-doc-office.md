# Phase 02 - Nhận diện định dạng bằng byte + đọc doc/docx/xlsx

## Context Links
- Spec: research mục 6 (định dạng), mục 8 (PoC `word-extractor`, `cfb`), mục 3 bài học Hermes/OpenClaw
- Code có sẵn: `src/knowledge/extract-docx-text.ts`, `src/knowledge/docx-sax-paragraph-builder.ts:55,93-96`, `src/knowledge/extract-xlsx-text.ts:36-38`, `src/knowledge/xlsx-sax-sheet-builder.ts`, `src/knowledge/ooxml-limits.ts`, `src/shared/read-zip-entry.ts`, `src/server/routes/kb-route-guards.ts:24` (`khopChuKyThat`), `src/zalo/zalo-image-variant.ts` (`readImageSize`)

## Overview
- Ưu tiên: CAO. Trạng thái: chưa làm.
- Một điểm vào duy nhất `trichXuatTep` chạy TRONG tiến trình con của phase 01: nhận diện định dạng từ byte, đọc chữ, trả kết quả có cấu trúc + danh sách trang PDF cần OCR.

## Key Insights
- `href`, `fileSize`, `fileExt` do client người gửi tự khai: không tin đuôi, không tin MIME của CDN (121/990 file là `octet-stream`).
- `word-extractor` 1.0.4 lấy cỡ sector thẳng từ header (shift 27 -> abort cả tiến trình; vòng A->B->A lặp vô hạn) -> BẮT BUỘC kiểm cấu trúc CFB trước.
- Cộng số Excel: ô kiểu số trong XML đã là số thô, không phụ thuộc định dạng hiển thị -> chỉ cộng ô kiểu số, không đoán "9.356" là nghìn hay thập phân. Ô công thức (thường là dòng TỔNG) không cộng để khỏi đếm hai lần.

## Requirements
- Định dạng: pdf (chữ), docx, xlsx, doc, ảnh (chỉ báo là ảnh để phase 04 chuyển hướng), văn bản (txt/csv/md), mã hóa, không rõ.
- docx: bỏ chữ trong run có `<w:vanish/>`. xlsx: bỏ sheet `veryHidden`, sheet `hidden` vẫn đọc nhưng gắn nhãn; báo số sheet đã bỏ.
- Trần ký tự tổng (`ATTACHMENT_EXTRACT_MAX_CHARS`, mặc định 400.000) - vượt thì cắt và đánh dấu.

## Architecture
```
trichXuatTep(buf, tran)  [cha]  -> xepHangTrichXuat -> chayTienTrinhCon(attachment-extract-child)
  con: nhanDienDinhDang(buf)
       pdf  -> docTrangPdf (+ phan loai trang o phase 03)
       docx -> extractDocxText ; xlsx -> extractXlsxSheets + thongKeSheet
       cfb  -> kiemCauTrucCfb -> ma-hoa | doc -> extractDocText
       van-ban -> utf-8 + tran
```

## Related Code Files
- Tạo (thư mục mới `src/attachments/`): `nhan-dien-dinh-dang-tep.ts`, `kiem-cau-truc-cfb.ts`, `extract-doc-text.ts`, `extract-xlsx-sheets.ts`, `thong-ke-sheet.ts`, `attachment-extract-types.ts`, `attachment-extract-child.ts`, `trich-xuat-tep.ts` + test tương ứng, `src/attachments/fixtures/tao-cfb-thu-nghiem.ts`
- Sửa: `src/knowledge/docx-sax-paragraph-builder.ts`, `src/knowledge/extract-xlsx-text.ts` (dựng trên `extractXlsxSheets`), `src/server/routes/kb-route-guards.ts` (dùng chung bộ nhận diện nếu gọn), `package.json` (+`word-extractor@1.0.4`), `src/config/env.ts`, `src/config/tuning-definitions.ts`

## Implementation Steps

**Interfaces dùng chung - `src/attachments/attachment-extract-types.ts` (Produces):**
```ts
export type DinhDangTep = "pdf" | "docx" | "xlsx" | "doc" | "anh" | "van-ban" | "ma-hoa" | "khong-ro";
export type MaLoiTep = "mat-khau" | "chua-ho-tro" | "hong" | "qua-lon";
export type ThongKeCot = { cot: string; tong: number; soO: number };
export type PhanNoiDung = {
  nhan: string;              // "Trang 3", "Sheet \"Tháng 3\" (ẩn)"
  chu: string;
  nguon: "chu" | "ocr";      // phase 03 thêm phần "ocr"
  thongKe?: { soHangDuLieu: number; cot: ThongKeCot[]; soOCongThuc: number };
};
export type KetQuaTrichXuatTep = {
  dinhDang: DinhDangTep;
  soTrang?: number;          // chỉ pdf
  phan: PhanNoiDung[];
  trangCanOcr: number[];     // pdf: trang không có lớp chữ (phase 03 điền)
  canhBao: string[];         // "Đã bỏ 1 sheet ẩn hẳn", "Đã cắt ở 400.000 ký tự"
};
/** Lỗi nội dung tệp, mang mã có kiểu - chở qua IPC thành LoiTuTienTrinhCon.ma rồi dựng lại */
export class LoiTep extends Error { readonly ma: MaLoiTep }
```

### Task 1: Nhận diện định dạng bằng byte

**Files:** Create `src/attachments/nhan-dien-dinh-dang-tep.ts`; Test `src/attachments/nhan-dien-dinh-dang-tep.test.ts`

**Produces:** `nhanDienDinhDang(buf: Buffer, duoiKhai: string): DinhDangTep | "cfb"` - trả `"cfb"` để Task 2 quyết `doc`/`ma-hoa`. Luật: `%PDF-` trong 1024 byte đầu -> pdf; zip có entry `word/document.xml` -> docx, `xl/workbook.xml` -> xlsx (zip khác -> khong-ro); magic `D0CF11E0A1B11AE1` -> cfb; `readImageSize` đọc được -> anh; `duoiKhai` thuộc `txt|csv|md` VÀ 64 KB đầu là UTF-8 hợp lệ không có byte NUL -> van-ban; còn lại khong-ro.

- [ ] **Step 1: Test hỏng** - bảng ca: PDF thật -> pdf; docx tối thiểu (dựng bằng `ooxml-zip-test-helper`) khai đuôi `.pdf` -> docx; zip thường đuôi `.docx` -> khong-ro; HTML `<!doctype html>` đuôi `.pdf` -> khong-ro; PNG đuôi `.pdf` -> anh; UTF-8 tiếng Việt đuôi `.txt` -> van-ban; cùng nội dung đuôi `.exe` -> khong-ro; byte CFB -> cfb.
- [ ] **Step 2:** `npx tsx --test src/attachments/nhan-dien-dinh-dang-tep.test.ts` -> FAIL. **Step 3:** cài đặt. **Step 4:** -> PASS.
- [ ] **Step 5:** Commit `feat(attachments): nhận diện định dạng tệp theo byte thật`

### Task 2: Kiểm cấu trúc CFB + đọc .doc

**Files:** Create `src/attachments/kiem-cau-truc-cfb.ts`, `src/attachments/extract-doc-text.ts`, `src/attachments/fixtures/tao-cfb-thu-nghiem.ts`; Test `src/attachments/kiem-cau-truc-cfb.test.ts`, `src/attachments/extract-doc-text.test.ts`; Modify `package.json`

**Produces:**
```ts
export type KetQuaKiemCfb =
  | { ok: true; coWordDocument: boolean; coEncryptedPackage: boolean }
  | { ok: false; lyDo: string };
export function kiemCauTrucCfb(buf: Buffer): KetQuaKiemCfb;
export async function extractDocText(buf: Buffer): Promise<string>; // ném LoiTep (attachment-extract-types.ts) có ma
```
Luật kiểm (thuần, không cấp phát theo số đọc từ file): magic đúng; byte order `FFFE`; (version 3 & shift 9) hoặc (version 4 & shift 12); mini shift 6; cutoff 4096; SATSize/MSATSize/SSATSize và chuỗi thư mục không vượt số sector của file; mọi liên kết next-sector < số sector; KHÔNG sector nào bị trỏ tới hai lần; duyệt chuỗi bằng bitmap đã-thăm (gặp lại = hỏng). `EncryptedPackage` -> `LoiTep("mat-khau")`; không có `WordDocument` -> `LoiTep("chua-ho-tro")`.

- [ ] **Step 1:** `pnpm add word-extractor@1.0.4` (+ `@types` nếu có; không có thì khai `declare module` tối thiểu trong `src/attachments/word-extractor.d.ts`).
- [ ] **Step 2: Test hỏng** - fixture dựng CFB: (a) hợp lệ có `WordDocument` -> ok; (b) shift 27 -> `ok:false`, chạy < 50 ms, không cấp phát lớn; (c) chuỗi A->B->A -> `ok:false`; (d) hai chuỗi chung đuôi -> `ok:false`; (e) có `EncryptedPackage` -> `ok:true, coEncryptedPackage:true`; `extractDocText` trên (e) ném `LoiTep` `ma === "mat-khau"`.
- [ ] **Step 3:** Chạy hai file test -> FAIL. **Step 4:** cài đặt. **Step 5:** -> PASS.
- [ ] **Step 6:** Kiểm thêm bằng một file `.doc` thật (tạo bằng Word "Save as 97-2003" có tiếng Việt, đặt ở `src/attachments/fixtures/mau-tieng-viet.doc`, < 30 KB, nội dung tự soạn không có dữ liệu thật) -> chữ ra đúng dấu.
- [ ] **Step 7:** Commit `feat(attachments): đọc tệp .doc sau khi kiểm cấu trúc CFB`

### Task 3: docx bỏ chữ ẩn

**Files:** Modify `src/knowledge/docx-sax-paragraph-builder.ts`; Test `src/knowledge/extract-docx-text.test.ts`

- [ ] **Step 1: Test hỏng** - đoạn có run thường "Hiện" + run có `<w:rPr><w:vanish/></w:rPr>` "Ẩn" -> `extractDocxText` ra "Hiện", không có "Ẩn". Run có `<w:vanish w:val="0"/>` vẫn hiện.
- [ ] **Step 2:** Chạy -> FAIL. **Step 3:** theo dõi `w:vanish` trong `w:rPr` của run hiện tại. **Step 4:** -> PASS (kể cả test bom `bom-1mb.docx` cũ).
- [ ] **Step 5:** Commit `fix(knowledge): bỏ chữ ẩn khi đọc docx`

### Task 4: xlsx theo sheet + thống kê

**Files:** Create `src/attachments/extract-xlsx-sheets.ts`, `src/attachments/thong-ke-sheet.ts`; Modify `src/knowledge/extract-xlsx-text.ts`, `src/knowledge/xlsx-sax-sheet-builder.ts` (giữ kiểu ô); Test `src/attachments/extract-xlsx-sheets.test.ts`, `src/attachments/thong-ke-sheet.test.ts`, `src/knowledge/extract-xlsx-text.test.ts`

**Produces:**
```ts
export type OXlsx = { giaTri: string; laSo: boolean; laCongThuc: boolean };
export type SheetDaDoc = { ten: string; hienThi: "hien" | "an" | "an-han"; hang: OXlsx[][] };
export async function extractXlsxSheets(buf: Buffer): Promise<SheetDaDoc[]>;
export function thongKeSheet(sheet: SheetDaDoc): { soHangDuLieu: number; cot: ThongKeCot[]; soOCongThuc: number };
```
`hienThi` đọc từ thuộc tính `state` của `<sheet>` trong `xl/workbook.xml`. `thongKeSheet`: dòng tiêu đề = dòng đầu có >= 1 ô chữ; `soHangDuLieu` = số dòng khác rỗng sau tiêu đề; `cot` chỉ gồm cột có >= 1 ô `laSo && !laCongThuc`, `tong` cộng đúng các ô đó, `cot` lấy chữ tiêu đề (rỗng thì tên cột Excel "C"). `extractXlsxText` (Kho tri thức) dựng lại trên `extractXlsxSheets`, bỏ sheet `an-han`.

- [ ] **Step 1: Test hỏng** - workbook 3 sheet (`hien`, `hidden`, `veryHidden`): `extractXlsxSheets` trả đúng `hienThi`; sheet có cột "SỐ CÂY" gồm 95, 114, 37 (ô số) + dòng TỔNG là công thức `=SUM()` có `<v>246</v>` -> `tong === 246`, `soO === 3`, `soOCongThuc === 1`; ô chuỗi "9.356" không được cộng; `extractXlsxText` không còn chữ của sheet `veryHidden`.
- [ ] **Step 2:** Chạy 3 file test -> FAIL. **Step 3:** cài đặt. **Step 4:** -> PASS.
- [ ] **Step 5:** Commit `feat(attachments): đọc xlsx theo sheet kèm thống kê máy chủ tự cộng`

### Task 5: Điểm vào `trichXuatTep` chạy trong tiến trình con

**Files:** Create `src/attachments/attachment-extract-child.ts`, `src/attachments/trich-xuat-tep.ts`; Modify `src/config/env.ts`, `src/config/tuning-definitions.ts`; Test `src/attachments/trich-xuat-tep.test.ts`

**Consumes:** `chayTienTrinhCon`, `xepHangTrichXuat` (phase 01), Task 1-4.
**Produces:** `export async function trichXuatTep(buf: Buffer, p: { duoiKhai: string; tranKyTu: number; tranTrangPdf: number; tran: TranTienTrinhCon }): Promise<KetQuaTrichXuatTep>` - ném `LoiTep` (mã có kiểu từ `LoiTuTienTrinhCon.ma`) hoặc `LoiTienTrinhConBiNgat`.
Env mới (Zod `.default()` + tuning): `ATTACHMENT_EXTRACT_MAX_CHARS` (400000), `ATTACHMENT_EXTRACT_TIMEOUT_MS` (60000), `ATTACHMENT_PDF_MAX_PAGES` (300).

- [ ] **Step 1: Test hỏng** - docx -> `dinhDang "docx"`, 1 phần `nguon "chu"`; xlsx 2 sheet -> 2 phần có `thongKe`; PDF chữ 3 trang -> 3 phần "Trang 1..3"; PDF bom -> `LoiTienTrinhConBiNgat` `vuot-ram`; CFB mã hóa -> `LoiTep` `mat-khau`; PDF có mật khẩu (fixture `src/attachments/fixtures/mau-co-mat-khau.pdf` < 5 KB, tạo một lần bằng Word/LibreOffice "Encrypt with password"; pdf.js ném `PasswordException`) -> `LoiTep` `mat-khau`; zip thường -> `LoiTep` `chua-ho-tro`; văn bản 500.000 ký tự với `tranKyTu: 1000` -> chữ dài 1000 + cảnh báo cắt.
- Script con `attachment-extract-child.ts` chỉ import module thuần (xem Security của phase 01).
- [ ] **Step 2:** Chạy -> FAIL. **Step 3:** cài đặt. **Step 4:** -> PASS. `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat(attachments): trích xuất tệp chat trong tiến trình con`

## Todo List
- [ ] Task 1 nhận diện byte
- [ ] Task 2 CFB + .doc
- [ ] Task 3 docx chữ ẩn
- [ ] Task 4 xlsx sheet + thống kê
- [ ] Task 5 điểm vào `trichXuatTep`

## Success Criteria
- 3 PoC (shift 27, vòng chuỗi, chung đuôi) bị chặn ở bộ kiểm, không chạm `word-extractor`.
- docx/xlsx mật khẩu ra mã `mat-khau`; file đổi đuôi được nhận đúng loại thật.

## Risk Assessment
- `word-extractor` không có types, bảo trì thưa (xuất bản 2021) - bọc sau bộ kiểm + tiến trình con; bám chặt bản `1.0.4`.
- Đổi `extractXlsxText` ảnh hưởng nội dung Kho tri thức đã nạp (sheet ẩn hẳn biến mất ở lần nạp lại) - ghi vào CHANGELOG.

## Security Considerations
- Mọi parser chạy trong tiến trình con; con trả mã lỗi có kiểu, không trả stack/đường dẫn.
- Không đọc comment, sheet `veryHidden`; chữ trong PDF render mode 3 (lớp OCR ẩn) GIỮ vì đó là chữ thật của bản quét.

## Next Steps
- Phase 03 điền `trangCanOcr` + phần `nguon: "ocr"`.

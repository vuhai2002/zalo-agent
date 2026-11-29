# Đọc tệp đính kèm từ chat (pdf / docx / doc / xlsx + OCR PDF quét) - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người dùng gửi file vào Zalo, bot đọc được nội dung qua tool `doc_file`, kể cả PDF quét, mà một file độc không làm sập được tiến trình.

**Architecture:** Parser giữ `href` của `share.file` -> bảng `tep_dinh_kem` (metadata + cache chữ hạn trượt). Mọi bước parse file chạy trong TIẾN TRÌNH CON có canh RSS (dùng chung với Kho tri thức). Trang PDF quét được render JPEG trong tiến trình con rồi gửi vision sidecar chép chữ. Model đọc qua tool, chữ không bao giờ vào `messages`.

**Tech Stack:** TypeScript, Node 24, AI SDK `ai@7`, `node:sqlite`, unpdf 2.x, @napi-rs/canvas 1.1.1, word-extractor 1.0.4, saxes (đã có).

**Spec:** `plans/261117-1525-doc-file-dinh-kem-tu-chat/reports/research-nhu-cau-va-huong-doc-file-dinh-kem.md` (mục 4-8 và 11-12 là quyết định đã chốt).

## Global Constraints

- Node >= 24 (`engines` trong `package.json`); pnpm v11, `minimumReleaseAge: 1440` giữ nguyên.
- Byte gốc của file KHÔNG chạm đĩa; chữ trích ra KHÔNG ghi vào bảng `messages`, KHÔNG vào log/trace.
- Mọi nhánh hỏng của tool bọc `ketQuaLoi(...)`; nội dung trả model bọc `wrapUntrustedContent` (nonce mới mỗi lần).
- Tải: chỉ https, host thuộc `zdn.vn, zadn.vn, dlfl.vn, flchat.vn, dlmd.me` (khớp `host === d || host.endsWith("." + d)`), kiểm TỪNG hop.
- Cache chữ: hết hạn sau `ATTACHMENT_CACHE_IDLE_HOURS` (24) giờ không đọc; xóa hẳn file sau `ATTACHMENT_RETENTION_DAYS` (7) ngày tính từ lúc gửi.
- OCR: tải sớm 5 trang; tối đa 50 trang/file; trần trang OCR theo người gửi mỗi giờ (60). Trần tệp tải mới theo người gửi mỗi giờ (30). Trích xuất chạy 1 việc mỗi lúc trên cả tiến trình.
- Tham số mới: khai Zod trong `src/config/env.ts` kèm `.default()` + `src/config/tuning-definitions.ts`; KHÔNG thêm vào `.env*.example`.
- Chuỗi tiếng Việt giữ dấu, dấu câu ASCII. File code < 200 dòng, kebab-case.
- Không đưa mã plan/phase vào comment, tên test, commit.
- Test: chạy ĐÚNG file test vừa sửa (`npx tsx --test <file>`); `pnpm test` chỉ một lần ở cuối; `pnpm typecheck` thoải mái.
- Không commit/push khi chưa được user cho phép từng lần.

## Review Focus

1. File gửi trong nhóm KHÔNG gọi bot, vài giờ sau người khác hỏi tới -> tải lười vẫn được, và chặn tool sau khi đọc vẫn áp. (Phase 04, 05)
2. CDN trả `200` kèm JSON/HTML nhỏ "expired", hoặc `200` rỗng -> báo "link hết hạn, gửi lại", không báo "file hỏng". (Phase 04)
3. Một người dội 10 file liền -> hàng đợi 1 việc, không OOM, `tepSo` 1..10 trỏ đúng file. (Phase 04, 05)
4. docx/xlsx có mật khẩu (CFB `EncryptedPackage`), PDF có mật khẩu -> câu "file có mật khẩu" riêng. (Phase 02)
5. Tiến trình con bị giết giữa chừng (OOM/timeout) -> không ghi cache cụt, lần gọi sau thử lại được. (Phase 01, 04)

## Phases

| # | Phase | Trạng thái |
|---|---|---|
| 01 | [Bộ chạy tiến trình con + vá PDF bom + nâng unpdf 2.x](phase-01-tien-trinh-con-va-va-pdf-bom.md) | Chưa làm |
| 02 | [Nhận diện định dạng + đọc doc/docx/xlsx](phase-02-nhan-dien-dinh-dang-va-doc-office.md) | Chưa làm |
| 03 | [OCR PDF quét](phase-03-ocr-pdf-quet.md) | Chưa làm |
| 04 | [Nhận tệp từ Zalo + bảng lưu + tải an toàn](phase-04-nhan-tep-zalo-va-kho-luu.md) | Chưa làm |
| 05 | [Tool `doc_file` + chặn tool sau khi đọc + ẩn log](phase-05-tool-doc-file-va-chan-tool.md) | Chưa làm |
| 06 | [Đo thật + tài liệu + CHANGELOG](phase-06-do-that-va-tai-lieu.md) | Chưa làm |

Thứ tự bắt buộc: 01 -> 02 -> 03 -> 04 -> 05 -> 06 (02, 03 cần bộ chạy của 01; 05 cần 02-04).

## Ngoài phạm vi
- xls, pptx, zip, html; sửa Word giữ định dạng; tách trang PDF; kênh Zalo Bot API (chỉ kênh cá nhân).
- Log debug đang ghi nguyên văn câu trả lời của bot (việc riêng, user đã chốt tách).

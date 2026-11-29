# Lấy bù tin lỡ và trả lời trễ - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mỗi lần listener kết nối, bot xin Zalo trả tin lỡ (cmd 510/511), ghi vào lịch sử và trả lời từng người có giãn nhịp, mở đầu bằng một câu vui xin lỗi vì trả lời muộn.

**Architecture:** Đọc phản hồi 510/511 từ khung WS thô (lấy cả `more`/`lastActionId` mà zca-js vứt), lưu mốc theo account. Tin lấy bù đi qua bước "nhận + lọc + ghi" tách ra từ router, rồi vào hàng chờ trả lời trễ; hàng chờ nhả từng hội thoại vào CHÍNH bộ gộp tin (`enqueueMessage`). Lời nhắc câu vui gắn vào nội dung lượt khi batch có tin lấy bù trễ quá ngưỡng.

**Tech Stack:** Node 24 + TypeScript (tsx), zca-js 2.3.0, `node:sqlite`, `node:test`, pnpm 11.

**Spec:** `plans/261120-1134-lay-bu-tin-lo-va-tra-loi-tre/design.md` (đọc kèm). Code tham chiếu để port: `D:\source-code\zalo-archive-mcp\src\zalo\offline-message-replay.ts` (+ `.test.ts`), `raw-ws-frame-listener.ts`, `mobile-sync/zca-mobile-sync-apis.ts` (`decodeWsEventData`), `src/storage/offline-replay-cursor-store.ts` (`isNewerZaloId`).

**Nhánh:** tạo `feat/lay-bu-tin-lo` từ `main` (KHÔNG từ `feat/doc-tep-dinh-kem`). Commit cuối mỗi phase.

## Global Constraints

- Mặc định: `LAY_BU_ENABLED`=true, `LAY_BU_TRAN_TUOI_GIO`=48, `LAY_BU_NGUONG_XIN_LOI_PHUT`=30, `LAY_BU_GIAN_CACH_MIN_GIAY`=20, `LAY_BU_GIAN_CACH_MAX_GIAY`=60, `LAY_BU_KHOANG_TOI_THIEU_PHUT`=10.
- Giao thức: timeout trang 8000 ms; trần 30 trang/lượt, chạm trần thì chạy tiếp từ mốc sau 60 s; trang kế xin sau 2000-4000 ms; 511 bắt đầu sau 510 thêm 2000-5000 ms.
- Tham số mới: khai trong `src/config/env.ts` (có `.default()`) + `src/config/tuning-definitions.ts`. KHÔNG thêm vào `.env.example`/`.env.production.example` (luật CLAUDE.md dự án).
- File < 200 dòng, kebab-case. `account-manager.ts` (236 dòng) chỉ được thêm tối đa ~6 dòng nối.
- Chuỗi tiếng Việt giữ dấu, dấu câu ASCII. Không ghi id/tên/tin thật của prod vào code, test, commit.
- Test: chạy đúng file test vừa sửa (`npx tsx --test <file>`); full suite `pnpm test` MỘT lần ở cuối phase 5. `pnpm typecheck` chạy thoải mái.
- Test chạm DB: `setupTestEnv()` TRƯỚC, `await import()` module DB sau (Bẫy khi viết test, CLAUDE.md).
- Mọi test mới phải qua phép phá: bỏ dòng logic chính thì test đỏ đúng dòng đó.
- Hành vi tin TRỰC TIẾP không đổi: test hiện có của router/bộ gộp/turn processor xanh mà không sửa test.

## Review Focus

1. Lần chạy đầu chưa có mốc, hàng chờ dài hơn 30 trang: phần tin lỡ gần đây nằm sau trần vẫn phải tới (chạy tiếp sau 60 s) - test ở phase 3.
2. Một tin vừa tới trực tiếp vừa nằm trong trang lấy bù: chỉ một dòng lịch sử, chỉ một lượt trả lời - test ở phase 2 + 4.
3. Tin nhóm lấy bù KHÔNG @mention bot: ghi thụ động hoặc bỏ như tin trực tiếp, không bao giờ vào hàng chờ trả lời - test ở phase 4.
4. Người đang chờ trong hàng nhắn tin mới và được trả lời: tin lỡ cũ của họ bị bỏ, không trả lời trễ, không xin lỗi (người dùng chốt lại) - test ở hàng chờ + đầu-cuối.
5. Tin lấy bù cũ hơn trần tuổi: không có dòng nào trong `messages` - test ở phase 4.

## Phases

| # | Phase | File | Trạng thái |
|---|---|---|---|
| 1 | Nâng zca-js 2.3.0 | [phase-01-nang-zca-js-2-3-0.md](phase-01-nang-zca-js-2-3-0.md) | chưa làm |
| 2 | Nền: msg_id, khử trùng, mốc, cấu hình | [phase-02-nen-khu-trung-moc-cau-hinh.md](phase-02-nen-khu-trung-moc-cau-hinh.md) | chưa làm |
| 3 | Giao thức xin bù 510/511 | [phase-03-giao-thuc-xin-bu.md](phase-03-giao-thuc-xin-bu.md) | chưa làm |
| 4 | Tiếp nhận + hàng chờ trả lời trễ | [phase-04-tiep-nhan-va-hang-cho-tra-loi-tre.md](phase-04-tiep-nhan-va-hang-cho-tra-loi-tre.md) | chưa làm |
| 5 | Câu xin lỗi vui, nối dây, tài liệu | [phase-05-loi-nhac-noi-day-tai-lieu.md](phase-05-loi-nhac-noi-day-tai-lieu.md) | chưa làm |

Phụ thuộc: 1 -> 2 -> 3 -> 4 -> 5 (tuần tự; 3 chỉ cần bảng mốc của 2).

## Sau khi xong

- Trước deploy: nâng tạm `LAY_BU_TRAN_TUOI_GIO` trên dashboard đủ phủ tin lỡ từ 2026-11-19 04:18 (giờ VN), deploy, đọc log lượt lấy bù đầu của `minh-triet`, rồi hạ về 48.

# Phase 02 - Client router + điều phối + cấu hình

## Overview
- Ưu tiên: cao. Trạng thái: chưa làm. Cần phase 01.

## Requirements
- `goiRouterChepLoi(doan)`: multipart `file` + `model` + `response_format=json` tới `<llm_base_url>/audio/transcriptions` bằng khóa LLM; trần 90 giây mỗi lời gọi.
  - 200 `{text}` -> ok (chuỗi rỗng = không có lời).
  - 503 capacity / 429 -> chờ rồi thử lại (tối đa 5 lần); 5xx khác / lỗi mạng -> thử 1 lần.
  - 401/403 -> lỗi cấu hình (khóa chưa được phép dùng model chép lời); 400 quá 120 giây -> `qua-dai`; 400 khác -> `khong-giai-ma`.
- Hàng đợi gọi router: 2 suất cả tiến trình, mỗi việc 1 suất (`taoGioiHanLuotTai`).
- `chepLoiAmThanh(buf, ...)`: cắt -> kiểm trần phút/tệp -> chép tuần tự -> ghép (nhiều đoạn thì gắn nhãn `[mm:ss - mm:ss]`).
- Suất phút mỗi người mỗi giờ: mở rộng `createHourlyRateLimit` nhận trọng số (mặc định 1, caller cũ không đổi).
- Cấu hình (`env.ts` + `tuning-definitions.ts`, nhóm "Nghe lời thoại"):
  - `TRANSCRIBE_MAX_MINUTES_PER_FILE` 45 (1-45)
  - `TRANSCRIBE_MAX_MINUTES_PER_HOUR` 120 mỗi người (5-1000)
  - `TRANSCRIBE_MAX_MB` 100 (5-150) cho tệp/video gửi trong chat
  - `TRANSCRIBE_AUTO_VOICE` bật
  - `TRANSCRIBE_MODEL` chỉ env, mặc định `cx/transcribe`

## Related files
- Tạo: `src/nghe/goi-router-chep-loi.ts`, `src/nghe/hang-doi-goi-chep-loi.ts`, `src/nghe/chep-loi-am-thanh.ts`, `src/nghe/cau-hinh-nghe.ts` + test.
- Sửa: `src/shared/hourly-rate-limit.ts` (+test), `src/config/env.ts`, `src/config/tuning-definitions.ts`.

## Success criteria
- Test với fetch giả: thử lại đúng số lần cho 503, không thử lại 401, trần thời gian bắn, hàng đợi không vượt 2.
- Đo thật một tệp 250 giây qua router: 3 đoạn, bản ghép đúng thứ tự.

## Risk / security
- Endpoint nội bộ của ChatGPT qua tài khoản Codex: trần phút/giờ là lớp bảo vệ tài khoản.
- Không log nội dung bản chép, không log URL tệp.

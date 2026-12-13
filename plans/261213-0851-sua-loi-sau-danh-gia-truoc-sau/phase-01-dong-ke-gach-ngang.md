# Phase 01: Dòng kẻ toàn dấu gạch bị nuốt

## Overview
Ưu tiên: vừa. Thư mời/thông báo người dùng soạn có dòng kẻ trang trí `-----`; mọi bản bot gửi đều mất dòng đó, kể cả khi người dùng nhắc rõ (thấy ở bot thật lẫn cả hai bản trong đợt đánh giá).

## Key Insights
- `src/zalo/markdown-to-zalo-styles.ts:130` bỏ "dòng kẻ ngăn của bảng markdown" bằng regex `^\s*\|?[-:|\s]*--[-:|\s]*\|?\s*$` - khớp luôn dòng chỉ có dấu gạch (`---`, `-----`), không cần dấu `|`.
- Dòng kẻ ngăn bảng thật luôn có `|` hoặc `:` (`|---|---|`, `---|---`, `:---:`); dòng toàn gạch là đường kẻ người dùng muốn thấy.

## Requirements
- Dòng chỉ gồm dấu gạch (có thể kèm khoảng trắng) giữ nguyên trên Zalo.
- Dòng kẻ ngăn bảng (có `|`) vẫn bị bỏ như cũ.

## Related Code Files
- Sửa: `src/zalo/markdown-to-zalo-styles.ts`
- Test: `src/zalo/markdown-to-zalo-styles.test.ts`

## Implementation Steps
1. Test đỏ: `-----` và `---` giữ nguyên; `|---|---|`, `---|---`, `| :---: | --- |` vẫn bị bỏ.
2. Sửa điều kiện bỏ dòng: chỉ bỏ khi dòng có `|`.
3. Phép phá + typecheck + CHANGELOG.

## Success Criteria
Test mới xanh, test cũ của bảng markdown vẫn xanh.

## Risk Assessment
Model đôi khi tự viết `---` làm vạch ngăn mục: giờ nó hiện ra thành dòng gạch trên Zalo thay vì biến mất. Chấp nhận: đó là đúng chữ model viết, và vẫn dễ đọc.

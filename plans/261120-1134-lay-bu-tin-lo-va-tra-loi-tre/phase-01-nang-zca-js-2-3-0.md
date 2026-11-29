# Phase 1: Nâng zca-js 2.2.0 -> 2.3.0

**Ưu tiên:** cao (nền cho cả plan, tự có giá trị: bản sửa cmd 551 - listener bỏ sót tin). **Trạng thái:** chưa làm.

**Bối cảnh:** diff src 2.2.0 -> 2.3.0 chỉ 8 file: listener xử lý cmd 551 như 501, `addReaction` ném
`ZaloApiError("Thread type is invalid")` khi `dest.type` không phải User/Group, thêm `logout`,
`getCloudMessage`. Commit "tự lấy phiên bản API lúc login" nằm SAU tag v2.3.0, không có trong bản npm.
2.3.0 phát hành 2026-11-14, đã qua `minimumReleaseAge` 1440.

### Task 1.1: Nâng gói và xác nhận không vỡ

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`
- Modify: `CHANGELOG.md` (mục `[Chưa phát hành]` > `### Sửa`)
- Memory: xóa `C:\Users\nghia\.claude\projects\D--source-code-zalo-agent\memory\zalo-agent-cho-zca-js-2-2-1-cmd-551.md` + dòng của nó trong `MEMORY.md`

**Interfaces:** Produces: zca-js 2.3.0 cho mọi phase sau (`Listener.sendWs`, `UserMessage`, `GroupMessage` export ở gốc gói).

- [ ] **Step 1:** `git switch main && git pull --ff-only && git switch -c feat/lay-bu-tin-lo`
- [ ] **Step 2:** `pnpm up zca-js@2.3.0` - Expected: `package.json` ghi `"zca-js": "2.3.0"` (giữ kiểu ghim của repo), lockfile đổi.
- [ ] **Step 3:** Rà chỗ gọi `addReaction` có thể truyền `dest.type` lạ: `Grep addReaction src`. Mọi chỗ phải truyền `ThreadType.User`/`ThreadType.Group`; chỗ nào truyền khác thì ghi lại (lỗi mới sẽ bị `catch` hiện có nuốt - xác nhận có `catch`).
- [ ] **Step 4:** `pnpm typecheck` - Expected: không lỗi.
- [ ] **Step 5:** Chạy các file test chạm zca-js trực tiếp: `npx tsx --test src/zalo/zalo-listener.test.ts src/zalo/account-manager-kenh.test.ts src/zalo/zalo-message-parser.test.ts` (file nào không tồn tại thì bỏ) - Expected: PASS. `zalo-listener.test.ts` nạp `apis/listen.js` thật nên nó là phép đo đường dẫn file của 2.3.0.
- [ ] **Step 6:** Thêm dòng CHANGELOG: "Nâng zca-js 2.3.0: listener không còn bỏ sót tin đến qua lệnh 551." Xóa memory "chờ zca-js 2.2.1".
- [ ] **Step 7:** Commit: `git add package.json pnpm-lock.yaml CHANGELOG.md && git commit -m "build(deps): nâng zca-js 2.3.0 (listener nhận tin cmd 551)"`

**Rủi ro:** `zalo-listener.test.ts` nạp `new URL("./apis/listen.js", import.meta.resolve("zca-js"))` - nếu 2.3.0 đổi cấu trúc `dist/` thì test này đỏ: sửa đường dẫn, không bỏ test.

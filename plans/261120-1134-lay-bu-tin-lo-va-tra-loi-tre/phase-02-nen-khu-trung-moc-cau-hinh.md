# Phase 2: Nền - msg_id, khử trùng, bảng mốc, cấu hình

**Ưu tiên:** cao. **Trạng thái:** chưa làm. **Spec:** design.md mục "Khử trùng", "Cấu hình".

### Task 2.1: Cột `messages.msg_id` + khử trùng tin đến

**Files:**
- Modify: `src/conversation/database.ts` (sau dòng `addColumnIfMissing("messages", "sender_id", "TEXT")`)
- Modify: `src/conversation/history-store.ts` (`StoredMessage`, `appendMessage`, hàm mới)
- Modify: `src/zalo/record-incoming-message.ts` (`ghiTinDenVaoHistory` truyền `msgId`)
- Test: `src/conversation/history-store-khu-trung-tin-den.test.ts` (mới)

**Interfaces:**
- Produces: `StoredMessage.msgId?: string`; `export function daCoTinDen(accountId: string, threadId: string, tin: { msgId: string; senderId: string; sentAt: string }): boolean` trong `src/conversation/khu-trung-tin-den.ts` (đã tách khỏi history-store vì vượt 200 dòng).

- [ ] **Step 1: Test đỏ** - ca:
  - `ghi tin có msgId rồi daCoTinDen cùng msgId -> true; msgId khác, cùng giây khác người -> false`
  - `dòng cũ KHÔNG có msg_id (ghi bằng appendMessage không truyền msgId): daCoTinDen khớp theo (role user, sender_id, created_at === sentAt) -> true; lệch 1 ms -> false`
  - `msgId rỗng "" không bao giờ khớp dòng khác cũng rỗng` (parser gán `""` khi thiếu)
  - `ghiTinDenVaoHistory ghi msg_id = msg.msgId` (đọc thẳng cột bằng `db.prepare`)
- [ ] **Step 2:** `npx tsx --test src/conversation/history-store-khu-trung-tin-den.test.ts` - Expected: FAIL (`daCoTinDen` chưa có).
- [ ] **Step 3: Cài**
  - `addColumnIfMissing("messages", "msg_id", "TEXT")` + `CREATE INDEX IF NOT EXISTS idx_messages_msg_id ON messages (account_id, thread_id, msg_id)` (chạy SAU addColumn).
  - `appendMessage` ghi `message.msgId || null` (hai câu INSERT đều thêm cột).
  - `daCoTinDen`: một câu SELECT `EXISTS(... msg_id = ? AND ? <> '') OR EXISTS(... msg_id IS NULL AND role='user' AND sender_id = ? AND created_at = ?)` giới hạn `account_id, thread_id`.
- [ ] **Step 4:** chạy lại - Expected: PASS. Phép phá: bỏ vế `msg_id IS NULL` -> ca dòng cũ đỏ.
- [ ] **Step 5:** Commit (gộp cùng 2.2, 2.3 nếu làm liền).

### Task 2.2: Bảng mốc lấy bù

**Files:**
- Modify: `src/conversation/database.ts` (CREATE TABLE trong `runMigrations`)
- Create: `src/conversation/offline-replay-cursor-store.ts`
- Modify: `src/config/account-store.ts` (`deleteAccount`: thêm `DELETE FROM offline_replay_cursors WHERE account_id = ?` cạnh các dòng dọn mồ côi, kèm chú thích cùng lý do)
- Test: `src/conversation/offline-replay-cursor-store.test.ts`

**Interfaces:**
- Produces:
  - `export type HangChoLayBu = "tin_1_1" | "tin_nhom";`
  - `export function docMocLayBu(accountId: string): Partial<Record<HangChoLayBu, string>>`
  - `export function luuMocLayBu(accountId: string, hangCho: HangChoLayBu, id: string): void` (chỉ TIẾN: id không mới hơn mốc đang có thì bỏ qua)
  - `export function xoaMocLayBu(accountId: string, hangCho: HangChoLayBu): void`
  - `export function laIdZaloMoiHon(id: string, moc: string | undefined): boolean` (port `isNewerZaloId` của archive: so độ dài chuỗi số rồi so từ điển; `moc` undefined -> true)

- [ ] **Step 1: Test đỏ** - ca: lưu/đọc theo account và hàng chờ tách bạch; `luuMocLayBu` với id cũ hơn không lùi mốc; `laIdZaloMoiHon("10","9") === true`; `xoaMocLayBu` chỉ xóa đúng hàng chờ; `deleteAccount` dọn bảng (test trong `account-store.test.ts` hiện có, thêm một ca).
- [ ] **Step 2:** chạy - FAIL. **Step 3:** cài, bảng `offline_replay_cursors (account_id TEXT NOT NULL, queue TEXT NOT NULL, last_id TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), PRIMARY KEY (account_id, queue))`. **Step 4:** PASS + phép phá (bỏ điều kiện chỉ-tiến -> đỏ).

### Task 2.3: Tham số cấu hình

**Files:**
- Modify: `src/config/env.ts` (6 khóa, theo mẫu `MESSAGE_BATCH_DEBOUNCE_MS` / `UPDATE_CHECK_ENABLED`)
- Modify: `src/config/tuning-definitions.ts` (nhóm `"sending"`, label/hint tiếng Việt)
- Modify: `src/config/runtime-tuning-settings.ts` (`LUAT_CHEO`: `LAY_BU_GIAN_CACH_MIN_GIAY <= LAY_BU_GIAN_CACH_MAX_GIAY`)
- Test: `src/config/runtime-tuning-settings.test.ts` (thêm ca luật chéo)

| Khóa | Kiểu | min-max | Mặc định | Đơn vị |
|---|---|---|---|---|
| `LAY_BU_ENABLED` | boolean | - | true | - |
| `LAY_BU_TRAN_TUOI_GIO` | number | 1-336 | 48 | giờ |
| `LAY_BU_NGUONG_XIN_LOI_PHUT` | number | 0-1440 | 30 | phút |
| `LAY_BU_GIAN_CACH_MIN_GIAY` | number | 0-600 | 20 | giây |
| `LAY_BU_GIAN_CACH_MAX_GIAY` | number | 0-600 | 60 | giây |
| `LAY_BU_KHOANG_TOI_THIEU_PHUT` | number | 0-1440 | 10 | phút |

- [ ] **Step 1:** Test đỏ: lưu MIN=70, MAX=60 bị từ chối kèm thông báo nêu cả hai khóa. **Step 2:** FAIL. **Step 3:** cài. **Step 4:** PASS; `pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(conversation): cột msg_id khử trùng tin đến, bảng mốc lấy bù và tham số lấy bù`

# Phase 5: Câu xin lỗi vui, nối dây, tài liệu

**Ưu tiên:** cao. **Trạng thái:** chưa làm. **Spec:** design.md mục "Câu mở đầu vui", "Thành phần", "Quan sát được".

### Task 5.1: Lời nhắc trả lời trễ trong nội dung lượt

**Files:**
- Create: `src/agent/loi-nhac-tra-loi-tre.ts`
- Modify: `src/agent/agent-turn-content.ts` (`buildCurrentTurnContent`: sau `parts.push({type:"text", text: dongTinCuaLuot(batch)})` thêm part text nếu lời nhắc khác `null`)
- Test: `src/agent/loi-nhac-tra-loi-tre.test.ts`

**Interfaces:**
- Produces: `export function loiNhacTraLoiTre(batch: ParsedMessage[], now: Date, nguongPhut: number, timeZone: string): string | null`. Gọi từ `buildCurrentTurnContent` với `new Date()`, `getTuning("LAY_BU_NGUONG_XIN_LOI_PHUT")`, `getTuning("BOT_TIMEZONE")` (kiểm hàm lấy timezone chuẩn của repo - CLAUDE.md nhắc có một hàm gom, dùng nó).

Chữ CỐ ĐỊNH (giữ nguyên, chỉ thay mốc giờ `HH:MM dd/mm` = `sentAt` SỚM NHẤT trong các tin `layBu`, theo `timeZone`, dùng `getDateTimeParts`):

```
[Lời nhắc hệ thống] Các tin trên gửi lúc bạn chưa đọc được (sớm nhất HH:MM dd/mm), giờ bạn mới thấy. Mở đầu câu trả lời bằng MỘT câu vui, tự nhiên xin lỗi vì trả lời muộn, xưng hô như mọi khi với người này. Lý do mơ hồ kiểu ngủ quên, bận tối mắt; KHÔNG bịa bệnh hay sự cố cụ thể, không nói chuyện kỹ thuật. Việc cần làm lâu thì nói đợi chút. Sau câu đó trả lời đầy đủ như bình thường.
```

Ca test:
- batch không có tin `layBu` -> `null`.
- tin `layBu` trễ 29 phút, ngưỡng 30 -> `null`; trễ 30 phút -> chuỗi.
- batch trộn [tin layBu 08:00, tin layBu 09:00, tin trực tiếp] -> mốc là 08:00 (theo timeZone `Asia/Ho_Chi_Minh`, sentAt UTC tự dựng tròn).
- `buildCurrentTurnContent` với batch có tin layBu trễ -> part text CUỐI là lời nhắc; batch thường -> không có part đó (test này chặn chuỗi cố định bị đổi lặng lẽ: khẳng định chứa "KHÔNG bịa bệnh").

- [ ] Step 1 test đỏ -> Step 2 FAIL -> Step 3 cài -> Step 4 PASS + phép phá (bỏ so ngưỡng -> ca 29 phút đỏ).
- [ ] Kiểm thêm: `buildCurrentTurnContent` có được dùng lại ở LƯỢT CHỐT (`runWrapUp` trong `agent-loop.ts`) không. Có -> lời nhắc tự đi theo; không -> ghi lại trong báo cáo phase, KHÔNG sửa `agent-loop.ts` (CLAUDE.md: không tách/không phình agent-loop).

### Task 5.2: Nối dây theo account

**Files:**
- Modify: `src/shared/test-env-setup.ts` (đặt `LAY_BU_GIAN_CACH_MIN_GIAY`/`MAX_GIAY` = "0" như `SEND_DELAY_*`)
- Create: `src/zalo/offline-replay/lay-bu-cho-account.ts`
- Modify: `src/zalo/zalo-listener.ts` (`startListener` thêm tham số cuối tùy chọn `hooks?: { khiKetNoi?: () => void; khiDong?: () => void }`; gọi `khiKetNoi` trong `onConnected` sau `keHoach.danhDauKetNoi`, `khiDong` trong `onClosed` trước khi lên lịch nối lại)
- Modify: `src/zalo/account-manager.ts` (TỐI ĐA ~6 dòng: `attachAccount` dựng sau `stopAccount(config.id)` và truyền hooks; `stopAccount` gọi `dungLayBuChoAccount`)
- Modify: `src/zalo/incoming-message-router.ts`: sau `nhanVaGhiTinDen` (đã tự khử trùng): kết quả khác `"trung"` và tin không self -> `layBuCuaAccount(config.id)?.khiTinTrucTiep(msg)` (đẩy mốc); kết quả `"tra-loi"` -> `layBuCuaAccount(config.id)?.nhaNgay(threadKey)` TRƯỚC `xepHangTraLoi` (tin chờ vào bộ gộp trước tin trực tiếp). Tách `khiTinTrucTiep` (chỉ đẩy mốc) và `nhaNgay` thành hai hàm của `LayBuCuaAccount`.
- Test: `src/zalo/offline-replay/lay-bu-cho-account.test.ts`

**Interfaces:**
- Consumes: `taoBoXinBu` (3.2), `ganNgheKhungWsTho`, `giaiMaKhungWs`, `docTrangLayBu`, `LENH_LAY_BU` (3.1), `HangChoTraLoiTre` (4.2), `tiepNhanTinLayBu` (4.3).
- Produces:
```ts
export type LayBuCuaAccount = { khiKetNoi(): void; khiDongKetNoi(): void; khiTinTrucTiep(msg: ParsedMessage): void; dung(): void };
export function batDauLayBuChoAccount(config: AccountConfig, api: API, selfId: string,
  tiem?: { enqueue?: (threadKey: string, msg: ParsedMessage) => void }): LayBuCuaAccount | null; // null với kênh bot
export function layBuCuaAccount(accountId: string): LayBuCuaAccount | undefined;
export function dungLayBuChoAccount(accountId: string): void;
```
Nối bên trong:
- 2 bộ nghe khung thô (510 và 511, subCmd 1): `giaiMaKhungWs` -> `docTrangLayBu` -> `bo.khiTrang`. Khung hỏng -> log debug, bỏ.
- `guiLenh` = `api.listener.sendWs({ version: 1, cmd, subCmd: 1, data })` (chữ ký `sendWs(payload, requireId?)` của 2.3.0; bọc try/catch, lỗi -> hàng chờ đó "do").
- `onTin` -> `tiepNhanTinLayBu`, đếm theo `KetQuaTiepNhan`; `onHangChoXong` log info (số trang, số tin, trạng thái, lý do); `onLuotXong` log tổng các bộ đếm rồi `hangCho.nha()`.
- `khiKetNoi`: `getTuning("LAY_BU_ENABLED")` false -> không làm gì (đọc mỗi lần để tắt trên dashboard ăn ngay).
- Tham số đọc LÚC DÙNG qua `getTuning` (không chụp lúc dựng): `khoangToiThieuMs` = `LAY_BU_KHOANG_TOI_THIEU_PHUT` x 60000; `gianCachMs` = [`LAY_BU_GIAN_CACH_MIN_GIAY`, `LAY_BU_GIAN_CACH_MAX_GIAY`] x 1000 CHUẨN HÓA `[Math.min(a,b), Math.max(a,b)]` (nút "Về mặc định" lách được luật chéo); `tranTuoiGio` = `LAY_BU_TRAN_TUOI_GIO` truyền vào `tiepNhanTinLayBu` mỗi tin, `now = new Date()`.
- `enqueue` mặc định = `enqueueMessage(threadKey, msg, (batch) => processBatch(config, kenhCaNhan(api), batch))` - đúng handler router dùng; TRẢ giá trị boolean của nó. `tranTinMoiNguoi: TRAN_TIN_DON`. `luuAnhTinBoQua` = `persistBatchImages(config.id, msgs).then(() => ganAnhVaoHistory(msgs))` như nhánh `!daNhan` của router.
- `khiTinTrucTiep(msg)`: `bo.khiTinTrucTiep(msg.isGroup ? "tin_nhom" : "tin_1_1", msg.msgId)` + `hangCho.nhaNgay(threadKey)`.
- `dung`: `bo.dung()`, `hangCho.dungVaBaoBoDo()`, gỡ 2 bộ nghe khung.

Ca test (api giả: `listener` là EventEmitter có `ws` EventEmitter, `cipherKey: null`, `sendWs` ghi lại; khung encrypt 0 dựng bằng helper của 3.1; setupTestEnv; `mock.timers`):
- phát `"connected"` -> `sendWs` cmd 510 `{first:true,lastId:null}`; đẩy khung 510 có 1 tin 1-1 `more:0`, khung 511 rỗng `more:0` -> 1 dòng `messages`, `tiem.enqueue` được gọi đúng 1 lần với tin `layBu:true`; mốc 510 đã lưu.
- `LAY_BU_ENABLED` false -> `"connected"` không gửi lệnh nào.
- `dungLayBuChoAccount` khi hàng chờ còn thread -> không enqueue thêm, log WARN có threadKey.
- Router + hàng chờ (Review Focus 4, đầu-cuối): thread đang chờ, `routeIncomingMessage` một tin trực tiếp cùng người -> bộ gộp nhận [tin lấy bù, tin trực tiếp] trong CÙNG một batch (đọc qua `layTinDangDo` hoặc handler giả; dọn `clearPendingBatches()`).

- [ ] Step 1 test đỏ -> Step 2 FAIL -> Step 3 cài -> Step 4 PASS; `pnpm typecheck`; chạy các file test của `zalo-listener`, `account-manager-*`, router.
- [ ] Step 5 Commit `feat(zalo): tự lấy bù tin lỡ mỗi lần listener kết nối và trả lời trễ kèm câu xin lỗi`

### Task 5.3: Tài liệu + kiểm cuối

**Files:** `CHANGELOG.md` (`[Chưa phát hành]` > `### Thêm`), `docs/system-architecture.md` (mục mới "Lấy bù tin lỡ": giao thức, khử trùng, trần tuổi, hàng chờ, giới hạn đã biết: restart giữa lúc nhả, `selfListen:false`, tin self có thể là của bot, thứ tự `id` trong lịch sử), `CLAUDE.md` (MỘT dòng "Quyết định đã chốt": đọc 510/511 từ khung WS thô vì zca-js vứt `more`/`lastActionId`, không vá zca-js; tin lấy bù đi qua `nhanVaGhiTinDen` rồi hàng chờ trễ, không vào thẳng bộ gộp), `docs/project-roadmap.md` (mốc V3.xx kế tiếp).

- [ ] `pnpm typecheck` - sạch.
- [ ] `pnpm test` MỘT lần - toàn xanh (đỏ thì chạy riêng file đỏ để phân biệt nhiễu hiệu năng với lỗi thật, như lần trước).
- [ ] Commit `docs: lấy bù tin lỡ và trả lời trễ` (KHÔNG dùng `docs:` cho file trong `.claude/`).
- [ ] Báo người dùng + nhắc bước deploy ở `plan.md` (nâng tạm trần tuổi). Hỏi trước khi push/deploy.

# Phase 4: Tiếp nhận tin lấy bù + hàng chờ trả lời trễ

**Ưu tiên:** cao. **Trạng thái:** chưa làm. **Spec:** design.md mục "Luồng", "Trần tuổi", "Chủ đã trả lời
tay", "Tin trực tiếp chen vào", "Giãn nhịp", "Restart giữa lúc nhả hàng chờ".

### Task 4.1: Tách router "nhận + lọc + ghi" và khử trùng tin trực tiếp

**Files:**
- Modify: `src/zalo/incoming-message-router.ts`
- Modify: `src/zalo/zalo-message-parser.ts` (`ParsedMessage` thêm `layBu?: true`, chú thích: tin đến từ lấy bù, KHÔNG phải tin trực tiếp)
- Test: `src/zalo/incoming-message-router-khu-trung.test.ts` (mới)

**Interfaces:**
- Consumes: `daCoTinDen` (2.1).
- Produces: `export function nhanVaGhiTinDen(config: AccountConfig, api: API, msg: ParsedMessage): "bo" | "ghi-thu-dong" | "tra-loi"` - đúng phần từ `reportPayloadAnomalies` tới hết khối ghi `ghiTinDenVaoHistory` của `routeIncomingMessage` hiện tại (biên nhận "đã nhận", contact/thread activity, tên nhóm, `shouldRespond`, ghi thụ động hoặc ghi trước khi xếp hàng). `routeIncomingMessage` = parse -> nếu `msg.msgId` và `daCoTinDen(...)` thì `return` (log debug) -> `nhanVaGhiTinDen` -> nếu `"tra-loi"` thì phần xếp hàng + nạp sẵn tệp + câu trấn an GIỮ NGUYÊN.

- [ ] **Step 1: Test đỏ:** gọi `routeIncomingMessage` hai lần với CÙNG một tin (cùng `msgId`) qua api giả -> `messages` có đúng 1 dòng và bộ gộp nhận đúng 1 tin (dọn bằng `clearPendingBatches()` trước khi nhả - Bẫy khi viết test). (Review Focus 2.)
- [ ] **Step 2:** FAIL. **Step 3:** tách hàm + thêm khử trùng. **Step 4:** PASS; chạy lại mọi file test đang import router (`Grep incoming-message-router src --glob *.test.ts`) - xanh không sửa test. Phép phá: bỏ dòng khử trùng -> đỏ.

### Task 4.2: Hàng chờ trả lời trễ

**Files:**
- Create: `src/zalo/offline-replay/hang-cho-tra-loi-tre.ts`
- Test: `src/zalo/offline-replay/hang-cho-tra-loi-tre.test.ts` (`mock.timers`)

**Interfaces:**
- Produces:
```ts
export class HangChoTraLoiTre {
  constructor(deps: {
    accountId: string;
    enqueue: (threadKey: string, msg: ParsedMessage) => void;
    gianCachMs: () => [min: number, max: number];
    luuAnhTinBoQua: (msgs: ParsedMessage[]) => void; // thread bị bỏ lượt mà tin có ảnh: như nhánh `!daNhan` của router
    random?: () => number;
  });
  them(threadKey: string, msg: ParsedMessage): void;
  ghiNhanTinSelf(threadKey: string, sentAt: string): void;
  nha(): void;                          // bắt đầu/tiếp tục nhả tuần tự; đang nhả thì no-op
  nhaNgay(threadKey: string): boolean;  // tin trực tiếp tới: đẩy NGAY tin chờ của thread vào enqueue
  dungVaBaoBoDo(): string[];            // hủy timer; log WARN danh sách threadKey + tên người gửi còn chờ
  soThreadDangCho(): number;
}
```
Hành vi = các ca test:
- `nha`: thread theo thứ tự `sentAt` sớm nhất; mỗi thread enqueue mọi tin của nó theo `sentAt`, rồi chờ `min + random*(max-min)` ms mới sang thread kế. Ca: 3 thread, `random:()=>0`, gap [20000,60000] -> enqueue thread 2 đúng ở tick 20000, không sớm hơn.
- Tin self `sentAt` SAU tin chờ cuối của thread -> bỏ thread (không enqueue, gọi `luuAnhTinBoQua`), KHÔNG tốn nhịp giãn. Self TRƯỚC tin chờ -> vẫn trả lời.
- `nhaNgay`: thread đang chờ -> enqueue ngay tin của nó, gỡ khỏi hàng, trả `true`; không có -> `false`. Ca (Review Focus 4): thread đang chờ, `nhaNgay` rồi enqueue tin trực tiếp -> thứ tự enqueue là [tin lấy bù..., tin trực tiếp] và tin lấy bù còn `layBu: true`.
- `them` sau khi đang nhả (lượt chạy tiếp sau trần): thread mới vào cuối hàng, được nhả.
- `dungVaBaoBoDo`: trả threadKey còn chờ, sau đó không enqueue gì nữa dù tick bao lâu.

- [ ] **Step 1:** viết ca. **Step 2:** FAIL. **Step 3:** cài. **Step 4:** PASS + phép phá (bỏ kiểm self -> đỏ; bỏ chờ giãn -> ca tick 20000 đỏ).

### Task 4.3: Tiếp nhận một tin lấy bù

**Files:**
- Create: `src/zalo/offline-replay/tiep-nhan-tin-lay-bu.ts`
- Test: `src/zalo/offline-replay/tiep-nhan-tin-lay-bu.test.ts` (setupTestEnv + import động)

**Interfaces:**
- Consumes: `nhanVaGhiTinDen` (4.1), `daCoTinDen` (2.1), `HangChoTraLoiTre` (4.2), `parseIncomingMessage`, `UserMessage`/`GroupMessage` từ `zca-js`.
- Produces:
```ts
export type KetQuaTiepNhan = "self" | "khong-hop-le" | "trung" | "qua-tuoi" | "bo" | "ghi-thu-dong" | "cho-tra-loi"; // "trung" do nhanVaGhiTinDen trả
export function tiepNhanTinLayBu(
  ctx: { config: AccountConfig; api: API; selfId: string; hangCho: HangChoTraLoiTre; now: Date; tranTuoiGio: number },
  hangChoZalo: HangChoLayBu,
  tinTho: Record<string, unknown>,
): KetQuaTiepNhan;
```
Thứ tự: bọc `new UserMessage(selfId, tinTho)` (tin_1_1) / `new GroupMessage(selfId, tinTho)` (tin_nhom) -> `parseIncomingMessage(config.id, selfId, boc, getTuning("ZALO_IMAGE_QUALITY"))` -> self: `hangCho.ghiNhanTinSelf(threadKey, tsThô)` (ms từ `tinTho.ts`; ts hỏng hoặc quá trần tuổi thì KHÔNG ghi nhận) -> thiếu threadId -> quá tuổi (`now - tsThô > tranTuoiGio` giờ, `tsThô` = `Number(tinTho.ts)` đọc THẲNG từ tin thô, KHÔNG dùng `msg.sentAt` vì `mocGuiCuaTinZalo` kẹp tin > 7 ngày về giờ nhận; `ts` hỏng/thiếu -> coi là quá tuổi; KHÔNG ghi gì) -> gán `msg.layBu = true` -> `nhanVaGhiTinDen` (TỰ khử trùng, trả `"trung"`) -> `"tra-loi"` thì `hangCho.them(\`${config.id}:${msg.threadId}\`, msg)`. Bọc try/catch: tin hỏng trả `"khong-hop-le"`, KHÔNG ném (một tin hỏng không được dừng cả trang).

Ca test (dùng tin thô tự dựng theo hình `TMessage` của zca-js; tên/ id giả kiểu `u-lan`, `g-1`):
- tin 1-1 hợp lệ, allowlist cho qua -> `"cho-tra-loi"`, 1 dòng `messages` với `msg_id` và `created_at` = giờ gửi, hàng chờ có 1 thread.
- cùng tin gọi lần 2 -> `"trung"`, vẫn 1 dòng.
- tin cũ hơn trần (tranTuoiGio 48, sentAt cách 49 giờ) -> `"qua-tuoi"`, 0 dòng (Review Focus 5).
- tin cũ 10 ngày (ts thô cách 240 giờ - `sentAt` bị kẹp về giờ nhận) -> vẫn `"qua-tuoi"`.
- `daCoTinDen` import từ `src/conversation/khu-trung-tin-den.ts`.
- tin nhóm KHÔNG @mention -> `"ghi-thu-dong"` hoặc `"bo"` theo cấu hình nhóm, hàng chờ rỗng (Review Focus 3).
- tin self -> `"self"`, 0 dòng, `ghiNhanTinSelf` được gọi.
- tin thô thiếu trường bắt buộc -> `"khong-hop-le"`, không ném.

- [ ] **Step 1:** viết ca. **Step 2:** FAIL. **Step 3:** cài. **Step 4:** PASS + phép phá (bỏ kiểm tuổi -> ca 49 giờ đỏ).
- [ ] **Step 5: Commit** `feat(zalo): tiếp nhận tin lấy bù qua bộ lọc chung và hàng chờ trả lời trễ có giãn nhịp`

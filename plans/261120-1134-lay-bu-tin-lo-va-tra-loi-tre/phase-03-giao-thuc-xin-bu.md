# Phase 3: Giao thức xin bù 510/511

**Ưu tiên:** cao. **Trạng thái:** chưa làm. **Spec:** design.md mục "Giao thức lấy bù".

Port từ archive (`offline-message-replay.ts`, `raw-ws-frame-listener.ts`, `decodeWsEventData`), BỎ: 3 hàng
chờ cảm xúc / sự kiện nhóm, `backfill_runs`, `requestNow`. Test archive (`offline-message-replay.test.ts`,
dùng `mock.timers` của `node:test`) là khuôn để port ca kiểm.

### Task 3.1: Đọc khung WS thô

**Files:**
- Create: `src/zalo/offline-replay/raw-ws-frame-listener.ts` (port 48 dòng của archive)
- Create: `src/zalo/offline-replay/giai-ma-khung-ws.ts`
- Create: `src/zalo/offline-replay/doc-trang-lay-bu.ts`
- Test: `src/zalo/offline-replay/doc-trang-lay-bu.test.ts`

**Interfaces:**
- Produces:
  - `export function ganNgheKhungWsTho(api: API, lenh: { cmd: number; subCmd: number }, onFrame: (frame: Buffer, cipherKey: string | null) => void, onError: (err: unknown) => void): () => void` - gắn lại sau mỗi `"connected"` (mỗi lần nối là WebSocket mới), trả hàm gỡ.
  - `export function giaiMaKhungWs(frame: Buffer, cipherKey: string | null): Record<string, unknown> | null` - JSON sau 4 byte đầu, `encrypt` 0 (JSON trơn) / 1 (base64 + gzip) / 2 (AES-GCM: iv 16 + aad 16 + body, tag 16 cuối, rồi gzip) / 3 (AES-GCM không gzip). Port nguyên thuật toán của archive; hỏng -> `null`, KHÔNG ném.
  - `export const LENH_LAY_BU: Record<HangChoLayBu, { cmd: 510 | 511; subCmd: 1 }>`
  - `export type TrangLayBu = { tin: Record<string, unknown>[]; more: boolean; lastActionId: string | null; evict: boolean }`
  - `export function docTrangLayBu(hangCho: HangChoLayBu, duLieu: Record<string, unknown>): TrangLayBu` - tin ở `msgs` (510) / `groupMsgs` (511); `duLieu.data` có thì đọc trong đó; `more` true khi `=== true || === 1`; `lastActionId` số hoặc chuỗi -> chuỗi; `evict` từ `queueStatus["510_1"|"511_1"].evict`.

- [ ] **Step 1: Test đỏ** - dựng khung giả bằng chính thuật toán ngược (helper trong test: `JSON.stringify` -> gzip -> AES-GCM với khóa test 32 byte) cho encrypt 0 và 2; ca: `giaiMaKhungWs` trả đúng object; khóa sai -> `null`; JSON hỏng -> `null`; `docTrangLayBu("tin_nhom", {data:{groupMsgs:[{}], more:1, lastActionId: 123, queueStatus:{"511_1":{evict:1}}}})` -> `{tin:[{}], more:true, lastActionId:"123", evict:true}`; thiếu `more` -> `false`; thiếu mảng tin -> `[]`.
- [ ] **Step 2:** `npx tsx --test src/zalo/offline-replay/doc-trang-lay-bu.test.ts` - FAIL.
- [ ] **Step 3:** cài 3 file. **Step 4:** PASS + phép phá (đổi `=== 1` của `more` -> ca `more:1` đỏ).

### Task 3.2: Bộ xin bù

**Files:**
- Create: `src/zalo/offline-replay/xin-bu-tin-lo.ts` (< 200 dòng; tách hằng số/kiểu ra file riêng nếu vượt)
- Test: `src/zalo/offline-replay/xin-bu-tin-lo.test.ts` (setupTestEnv + import động vì chạm bảng mốc)

**Interfaces:**
- Consumes: `docMocLayBu`, `luuMocLayBu`, `xoaMocLayBu`, `laIdZaloMoiHon` (phase 2); `TrangLayBu`, `LENH_LAY_BU` (3.1).
- Produces:
```ts
export type KetQuaHangCho = { hangCho: HangChoLayBu; trangThai: "du" | "do"; lyDo: string | null; soTrang: number; soTin: number };
export type BoXinBu = {
  khiKetNoi(): void;
  khiDongKetNoi(): void;
  khiTrang(hangCho: HangChoLayBu, trang: TrangLayBu): void;
  khiTinTrucTiep(hangCho: HangChoLayBu, msgId: string): void;
  dung(): void;
};
export function taoBoXinBu(deps: {
  accountId: string;
  guiLenh: (cmd: 510 | 511, data: { first: boolean; lastId: string | null; preIds: [] }) => void;
  onTin: (hangCho: HangChoLayBu, tinTho: Record<string, unknown>) => void;
  onHangChoXong: (kq: KetQuaHangCho) => void;
  onLuotXong: () => void;
  khoangToiThieuMs: () => number;
  now?: () => number;
  random?: () => number;
}): BoXinBu;
```

Hành vi (mỗi gạch là một ca test, port tên ca từ archive khi khớp):
- `khiKetNoi`: xin 510 ngay `{first:true, lastId: mốc ?? null}`, 511 sau 2000 + random*3000 ms. Lần trước bắt đầu cách chưa tới `khoangToiThieuMs()` VÀ lượt trước "du" -> không xin.
- `khiTrang`: LUÔN gọi `onTin` cho từng tin của trang (khử trùng ở tầng sau lo việc trùng) - kể cả trang về trễ ngoài lượt; chỉ phần lật trang/mốc mới cần lượt đang chạy. Rồi `luuMocLayBu(lastActionId)`. `more` true -> xin `{first:false, lastId: lastActionId}` sau 2000 + random*2000 ms. `more` false -> kết thúc "du" (hoặc "do" nếu từng thấy `evict`).
- Trang không về sau 8000 ms -> "do"; nếu là trang ĐẦU xin TỪ MỐC -> `xoaMocLayBu(accountId, hangCho, mocDaXin)` (truyền ĐÚNG mốc đã xin; hàm chỉ xóa khi DB vẫn giữ mốc đó).
- Mốc đọc THẲNG DB mỗi lần (`docMocLayBu`), không giữ bản RAM. `luuMocLayBu` bọc try/catch tại chỗ gọi (log warn). `lastActionId` số -> `String()` trước khi lưu.
- `more` true mà `lastActionId` null hoặc bằng mã vừa xin -> "do", không xin lặp.
- Chạm 30 trang -> "do" ("chạm trần trang") và hẹn chạy tiếp hàng chờ đó từ mốc sau 60000 ms TRONG cùng kết nối. Ca test bắt buộc (Review Focus 1): 35 trang `more:true` -> sau 30 trang dừng, tick 60 s, xin trang 31 bằng mốc đã lưu, tới trang 35 `more:false` -> "du".
- `khiDongKetNoi`: hủy mọi timer + lượt dở, GIỮ mốc; lượt dở -> lần `khiKetNoi` sau xin lại ngay bất kể khoảng tối thiểu.
- `khiTinTrucTiep`: chỉ đẩy mốc khi hàng chờ đó đã "du" trong kết nối hiện tại, và chỉ TIẾN.
- `onLuotXong` gọi khi cả hai hàng chờ đều kết thúc (du hoặc do) - mỗi lượt đúng một lần; lượt chạy tiếp sau trần cũng gọi lại khi xong.
- `dung`: hủy mọi timer, không gọi callback nào nữa.

- [ ] **Step 1:** viết các ca trên (`mock.timers.enable({apis:["setTimeout"]})`, `random: () => 0`, `guiLenh` ghi lại lệnh). **Step 2:** FAIL. **Step 3:** cài. **Step 4:** PASS; phép phá ít nhất: bỏ hẹn chạy tiếp sau trần (ca 35 trang đỏ), bỏ `xoaMocLayBu` (ca Zalo im đỏ), bỏ điều kiện "đã du" của `khiTinTrucTiep` (đỏ).
- [ ] **Step 5: Commit** `feat(zalo): bộ xin bù tin lỡ cmd 510/511 đọc khung WS thô`

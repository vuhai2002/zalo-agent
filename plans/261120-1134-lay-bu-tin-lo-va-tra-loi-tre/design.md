# Design: lấy bù tin lỡ và trả lời trễ

Ngày: 2026-11-20. Trạng thái: chờ người dùng duyệt. Plan: `plan.md` cùng thư mục.

Quyết định Claude tự chốt (người dùng kiểm khi đọc): đọc `more`/`lastActionId` từ khung WS thô thay vì đoán
"trang rỗng = hết"; chạm trần 30 trang thì chạy tiếp sau 60 giây trong cùng kết nối; tin self coi là "đã có
người trả lời" dù có thể là của bot; tin quá trần tuổi bỏ hẳn không ghi; câu xin lỗi là lời nhắc gắn vào
nội dung lượt chứ không phải tin riêng.

## Vì sao

Ca thật 2026-11-19: DNS của VPS chết vài phút, bot crash, lúc boot DNS vẫn chết nên account cá nhân
`minh-triet` nằm im khoảng 30 giờ (đã sửa ở commit `8ae9db7`). Mọi tin người ta gửi trong khoảng đó
KHÔNG BAO GIỜ tới bot: DB prod không có dòng nào từ 2026-11-18T16:09Z tới 2026-11-20T03:xxZ. Người
nhắn bị bỏ rơi, chủ bot không biết ai đã nhắn.

Zalo giữ một HÀNG CHỜ tin cho mỗi tài khoản (khoảng 2 tuần, đo ở `..\zalo-archive-mcp`) và trả lại khi
client xin bằng `cmd 510` (tin 1-1) / `cmd 511` (tin nhóm). Zalo Web và `zalo-archive-mcp` đều xin mỗi
lần kết nối. zalo-agent chưa bao giờ xin.

Người dùng muốn: tin lỡ được GHI vào lịch sử VÀ bot TRẢ LỜI, mở đầu bằng MỘT câu vui xin lỗi vì trả lời
muộn ("ngủ quên", "bận tối mắt"...), xưng hô đúng người, để người nhắn không thấy hụt hẫng.

## Mục tiêu

- Mỗi lần listener kết nối (boot, nối lại, bật từ dashboard) bot tự xin bù tin 1-1 và tin nhóm từ mốc
  đã lưu, lật trang tới hết.
- Tin lấy bù đi qua ĐÚNG bộ lọc + cách ghi của tin trực tiếp (allowlist, nhóm phải @mention, ghi
  `created_at` = giờ người ta bấm gửi).
- Tin lấy bù đủ điều kiện thì được trả lời; lượt đó mở đầu bằng một câu vui nếu tin trễ quá ngưỡng.
- Không ai nhận hai câu trả lời cho cùng một tin; không trả lời tin chủ bot đã tự trả lời tay.
- Nâng zca-js 2.2.0 -> 2.3.0 (có sẵn bản sửa cmd 551: listener bỏ sót tin).

## Không làm

- Lấy bù cảm xúc (610/611) và sự kiện nhóm (603) như archive: bot không dùng tới.
- Vá zca-js (`pnpm patch`): `more`/`lastActionId` đọc thẳng từ khung WS thô (xem "Giao thức lấy bù").
- Đồng bộ lịch sử từ điện thoại (đường cứu khi phiên mới bằng QR không được Zalo gửi bù).
- Kênh bot (Zalo Bot API): không có listener websocket, không có hàng chờ này.

## Không được xảy ra (anti-goals)

- Bot đi trả lời tin từ nhiều ngày trước (lần đầu chưa có mốc, Zalo trả phần cũ nhất của ~2 tuần).
- Cả chục hội thoại được trả lời dồn trong vài giây sau một lần chết dài (kiểu dồn dập dễ bị Zalo gắn cờ).
- Câu xin lỗi bịa chuyện cụ thể (bệnh, tai nạn) - người ta hỏi lại là phải bịa tiếp. Người dùng chốt:
  lý do mơ hồ, vui.
- Câu xin lỗi ở lượt chỉ trễ vài giây (chớp mạng).
- Tin lấy bù cũ chen vào lịch sử làm model đọc sai thứ tự hội thoại ở các lượt sau.

## Ràng buộc

- CLAUDE.md: tin bị lọc phải bị chặn TRƯỚC khi gọi LLM; mọi lượt cùng thread chạy tuần tự qua
  `runOnThreadChain`; không bọc `Promise.race` quanh việc đã `enqueueSend`; tool không ném.
- `messages` chưa có cột mã tin Zalo; history đọc theo `ORDER BY id`.
- Lấy bù chỉ chạy trên phiên CŨ (đăng nhập bằng cookie). Phiên mới bằng QR: Zalo trả 0 tin (đo ở archive).
- zca-js 2.3.0: `listener.requestOldMessages(threadType, lastId)` gửi `{first: true, lastId}` - KHÔNG
  lật trang được (luôn `first: true`). Phải tự `listener.sendWs({version:1, cmd, subCmd:1, data:{first,
  lastId, preIds:[]}})` như archive. zca-js phát sự kiện `old_messages(messages, threadType)` nhưng VỨT `more`/`lastActionId` -
  object cùng kiểu với tin trực tiếp, `parseIncomingMessage` đọc được.
- File < 200 dòng (`account-manager.ts` đã 236 dòng: KHÔNG thêm vào đó).

## Các cách đã cân nhắc

1. **Đi chung đường tin thường**: ném tin lấy bù thẳng vào `routeIncomingMessage`. Tận dụng hết, nhưng
   bộ gộp chỉnh cho tin trực tiếp nên tin theo trang dễ vỡ thành nhiều lượt cho một người, và giãn nhịp
   giữa các người phải chen vào bộ gộp - chỗ nhạy cảm nhất của repo.
2. **Đường riêng hoàn toàn**: gom theo người rồi tự chạy `processBatch`. Giãn nhịp dễ, nhưng chép lại
   logic lọc/ghi của router và tự lo khoá thread - hai chỗ sẽ lệch nhau.
3. **Lai (NGƯỜI DÙNG CHỌN)**: tách router thành "nhận + lọc + ghi" và "xếp hàng trả lời". Tin lấy bù
   đi bước đầu y như tin thường, rồi vào HÀNG CHỜ LẤY BÙ thay vì bộ gộp. Lấy bù xong, hàng chờ nhả
   từng hội thoại một vào CHÍNH bộ gộp (`enqueueMessage`), cách nhau 20-60 giây. Bộ gộp lo khoá thread,
   tin chen, trần batch như mọi lượt; không thêm đường chạy lượt thứ hai.

## Thiết kế

### Luồng

```
listener "connected"
  -> bo-lay-bu.batDau(accountId)            (bỏ nếu vừa lấy bù < N phút trước)
     -> sendWs 510 {first:true, lastId: mốc 1-1}     -> khung WS thô 510 -> trang 1..n (theo more)
     -> vài giây sau sendWs 511 (mốc nhóm)            -> khung WS thô 511 -> trang 1..n
        mỗi trang: với từng tin -> tiepNhanTinLayBu(msg)
          - bỏ: isSelf (nhưng NHỚ là chủ đã nhắn trong thread này lúc nào)
          - bỏ: đã có trong DB (khử trùng, xem dưới)
          - bỏ: cũ hơn LAY_BU_TRAN_TUOI_GIO (không ghi, không trả lời)
          - còn lại: router bước 1 (nhận + lọc + ghi). Nếu quyết định là "trả lời" thì đưa vào
            hàng chờ lấy bù theo threadKey (KHÔNG enqueueMessage).
        mốc = lastActionId; more=false -> xong; không về 8s -> dở; chạm 30 trang -> chạy tiếp sau 60s
  -> cả hai hàng chờ xong -> hang-cho-tra-loi-tre.nha()
     -> mỗi threadKey: bỏ nếu chủ đã nhắn tay SAU tin chờ cuối; còn lại enqueueMessage từng tin
        (đánh dấu treTu = sentAt sớm nhất), chờ ngẫu nhiên LAY_BU_GIAN_CACH_* rồi thread kế
```

### Giao thức lấy bù (chốt theo archive, đã chạy thật ở đó)

- KHÔNG đoán "trang rỗng = hết" và KHÔNG lật trang bằng msgId tin cuối: chưa ai đo hai giả định đó, và
  archive có bằng chứng Zalo đôi khi IM LẶNG khi xin từ mốc. Làm đúng như archive: phản hồi 510/511 mang
  `{msgs|groupMsgs, more, lastActionId, queueStatus}`; zca-js 2.3.0 vứt mọi trường trừ tin.
- Đọc phản hồi từ KHUNG WS THÔ: port `raw-ws-frame-listener.ts` (48 dòng, gắn lại sau mỗi "connected"
  vì mỗi lần nối là một WebSocket mới) + bộ giải mã `decodeWsEventData` của archive. Lấy CẢ tin lẫn meta
  từ cùng một khung rồi bọc tin bằng `new UserMessage(uid, m)` / `new GroupMessage(uid, m)` (zca-js
  export ở gốc) - không trông vào sự kiện `old_messages`: handler của zca-js `await` giải mã nên phát SAU
  handler đồng bộ của mình, ghép trang với meta theo thứ tự tới là ghép sai.
- Xin: `{first:true, lastId: mốc}` (chưa có mốc thì `null`); còn `more` thì `{first:false, lastId:
  lastActionId}` sau 2-4 giây. Mỗi trang về lưu `lastActionId` làm mốc. `more` false = hết (lượt "đủ").
- Trang không về trong 8 giây: dừng lượt (dở). Nếu đó là trang ĐẦU xin TỪ MỐC thì bỏ mốc (Zalo chê mốc),
  lần sau xin từ đầu hàng chờ - như archive. Mất kết nối giữa chừng thì GIỮ mốc.
- Trang báo `more` mà thiếu `lastActionId` hoặc trùng mã trang trước: dừng (dở), không lặp.
- `queueStatus["510_1"|"511_1"].evict` bật: log cảnh báo "Zalo đã bỏ bớt phần cũ".
- Lấy bù xong một hàng chờ thì tin TRỰC TIẾP sau đó đẩy mốc lên (archive `onLiveEvent`, cùng hệ id) -
  không có bước này thì sau một kết nối ổn định dài mốc rất cũ.
- Trần 30 trang mỗi lượt. Chạm trần thì CHẠY TIẾP từ mốc trong cùng kết nối sau 60 giây (không đợi lần
  nối lại - kết nối ổn định có thể sống nhiều ngày). Cần cho lần chạy đầu: chưa có mốc thì Zalo trả từ
  phần cũ nhất của ~2 tuần, phần tin lỡ thật nằm ở cuối.

### Thành phần (file mới, đặt tên tạm - người làm chốt)

- `src/zalo/offline-replay/xin-bu-tin-lo.ts`: gửi 510/511, lật trang, timeout trang, trần trang, lưu
  mốc mỗi trang, đóng/hủy khi listener đóng. Port từ `zalo-archive-mcp/src/zalo/offline-message-replay.ts`
  (bỏ 3 hàng chờ cảm xúc / sự kiện nhóm, bỏ `backfill_runs`; đọc meta từ khung WS thô thay vì bản vá).
- `src/zalo/offline-replay/raw-ws-frame-listener.ts` + bộ giải mã khung: port từ archive.
- `src/zalo/offline-replay/tiep-nhan-tin-lay-bu.ts`: lọc self/khử trùng/tuổi rồi gọi router bước 1.
- `src/zalo/offline-replay/hang-cho-tra-loi-tre.ts`: hàng chờ theo threadKey, nhả có giãn nhịp, hủy
  một thread khi có tin trực tiếp tới (xem "Tin trực tiếp chen vào").
- Tách `routeIncomingMessage` (`incoming-message-router.ts`) thành một hàm bước 1 trả về quyết định
  + `msg` đã ghi, và phần xếp hàng giữ nguyên cho tin trực tiếp. Hành vi tin trực tiếp KHÔNG đổi.
- Mốc: bảng mới `offline_replay_cursors (account_id, queue, last_id, updated_at, PK(account_id, queue))`.
  `deleteAccount` phải xóa theo (cùng lớp mồ côi/hồi sinh như `scheduled_jobs`, `friend_requests`).
- Nối vào `zalo-listener.ts`: gắn bộ nghe khung thô và gọi `batDau` khi `connected`; `onClosed` hủy
  phần XIN BÙ đang dở (giữ mốc). Hàng chờ trả lời trễ KHÔNG bị hủy khi listener đóng - tin đã ghi, lượt
  trả lời gửi qua kênh khi tới lượt như mọi lượt khác. Phần quản lý gắn qua `attachAccount`/`stopAccount` mà không phình `account-manager.ts`.

### Khử trùng

- Thêm cột `messages.msg_id TEXT` (nullable) + chỉ mục `(account_id, thread_id, msg_id)`.
  `ghiTinDenVaoHistory` ghi `msg.msgId` cho MỌI tin đến từ nay.
- Tin lấy bù bị coi là đã có nếu: trùng `msg_id`, HOẶC (dòng cũ chưa có `msg_id`) trùng
  `(account_id, thread_id, role='user', sender_id, created_at = sentAt)`. Vế sau cần cho lần chạy đầu
  sau deploy vì mọi dòng hiện có đều chưa có `msg_id`.
- Kiểm rồi ghi trong cùng một nhịp đồng bộ (node:sqlite đồng bộ) nên tin trực tiếp và tin lấy bù cùng
  một mã không lọt cả hai.
- Tin trực tiếp cũng phải khử trùng theo `msg_id`: Zalo có thể đẩy trực tiếp một tin vừa nằm trong
  trang lấy bù.

### Trần tuổi và thứ tự lịch sử

- Tin lấy bù có `sentAt` cũ hơn `LAY_BU_TRAN_TUOI_GIO` (mặc định 48) tính tới lúc nhận: BỎ HẲN, không
  ghi. Ghi vào là đặt tin cũ nhiều ngày vào chỗ MỚI NHẤT của lịch sử (history đọc theo `id`).
- Tin trong trần vẫn được ghi với `id` mới hơn các tin trực tiếp đã có - giới hạn đã biết, chấp nhận:
  chúng là batch của lượt trả lời trễ nên model thấy chúng là "tin hiện tại" kèm nhãn giờ thật; chỉ các
  lượt SAU mới thấy chúng nằm sau trong lịch sử. KHÔNG đổi `ORDER BY id` toàn cục.
- Ca riêng cho sự cố 2026-11-19: tới lúc deploy, tin lỡ đã có thể quá 48 giờ. Trước deploy nâng tạm
  trần trên dashboard (vd 96) rồi hạ lại.

### Câu mở đầu vui

- `ParsedMessage` thêm trường tùy chọn đánh dấu tin lấy bù (vd `layBu: true`). Lượt có ít nhất một tin
  lấy bù mà `now - sentAt` sớm nhất >= `LAY_BU_NGUONG_XIN_LOI_PHUT` (mặc định 30) thì thêm một lời nhắc
  vào ĐUÔI ĐƯỢC BẢO VỆ của lượt (cùng chỗ tin chen + lời nhắc, `agent-loop.ts`), nội dung kiểu:
  > Các tin trên gửi lúc bạn chưa đọc được (sớm nhất [dd/mm HH:MM]), giờ bạn mới thấy. Mở đầu câu
  > trả lời CHỐT gửi người này bằng MỘT câu vui, tự nhiên xin lỗi vì trả lời muộn, xưng hô như mọi khi
  > với người này. Lý do mơ hồ kiểu ngủ quên, bận tối mắt; KHÔNG bịa bệnh hay sự cố cụ thể, không nói
  > chuyện kỹ thuật. Nếu chưa làm xong được việc người ta nhờ thì nói sẽ xử lý ngay. Sau câu đó trả
  > lời đầy đủ như bình thường.
  (Sửa sau rà: bot chỉ gửi chữ của step CUỐI, nên "CHỐT"; "đợi chút" trong câu chốt vô nghĩa vì việc
  đã xong lúc gửi - giữ ý "sẽ xử lý ngay" của người dùng cho ca chưa làm xong.)
- Một câu duy nhất, trong cùng tin trả lời (kiểu A người dùng chọn) - không gửi tin chào riêng.
- Model đã thấy nhãn `[dd/mm hh:mm]` từng tin + ngày giờ hiện tại trong system prompt.

### Chủ đã trả lời tay

- Tin `isSelf` trong trang lấy bù không ghi, không trả lời, nhưng ghi nhận "tài khoản nhắn lúc T" theo thread.
- Lúc nhả hàng chờ: thread có tin self SAU tin chờ cuối -> bỏ lượt (đã ghi lịch sử, không trả lời).
- Giới hạn đã biết, chấp nhận (người làm quyết theo): (a) tin self có thể là của CHÍNH BOT (scheduler,
  tool gửi file) chứ không phải chủ - nhưng tin chờ nằm trong khoảng bot không nghe, mà lúc đó bot thường
  cũng không gửi gì, nên hậu quả hiếm và chỉ là bỏ một lượt; (b) chủ nhắn tay trên điện thoại TRONG lúc
  hàng chờ đang nhả (vài phút) thì bot không thấy vì `selfListen: false` - đổi `selfListen` nằm ngoài phạm
  vi. Không ghi `msgId` tin bot gửi để phân biệt (YAGNI).

### Tin trực tiếp chen vào (người dùng chốt lại 2026-11-20)

- Người có tin lấy bù đang chờ nhắn tin TRỰC TIẾP mà bot sắp trả lời (ra "tra-loi"): họ đã biết bot
  chạy lại rồi, nên BỎ HẲN các tin lỡ của họ - không trả lời riêng, không xin lỗi. Lượt đó chỉ trả lời
  tin mới (tin cũ vẫn trong lịch sử làm ngữ cảnh). Hàng chờ nhớ mốc giờ tin trực tiếp đó theo thread:
  tin lỡ CŨ hơn tới sau (trang về muộn) cũng bỏ; tin lỡ MỚI hơn (lần mất mạng sau) xử lý như thường.
- Tin trực tiếp bị lọc (vd nhóm không @mention) không tính: người ta chưa thấy bot trả lời.
- Tính theo NGƯỜI GỬI (cùng khóa với bộ gộp): trong nhóm, B nhắn lại chỉ bỏ tin lỡ của B.
- Tin cũ của người đó đã nhả vào bộ gộp nhưng lượt chưa chạy (cửa sổ debounce vài giây; trong nhóm có
  thể lâu hơn khi thread bận): gỡ cờ trễ -> lượt trả lời chung, KHÔNG xin lỗi. Gỡ hẳn khỏi bộ gộp thì
  phải đụng bộ gộp - giới hạn đã biết, chấp nhận.
- (Bản đầu gộp tin lỡ với tin mới vào một lượt kèm câu xin lỗi - người dùng đổi.)

### Restart giữa lúc nhả hàng chờ (người dùng chốt: chấp nhận + log)

- Hàng chờ trả lời trễ chỉ sống trong RAM. Restart/deploy khi còn thread chưa nhả thì những thread đó
  KHÔNG được trả lời (tin đã ghi + mốc đã qua). Lúc dừng (`stopAllAccounts`/`stopAccount`) log CẢNH BÁO
  liệt kê tên + threadId các hội thoại bị bỏ dở để chủ bot tự nhắn. Không thêm bảng/cột để làm bền.

### Giãn nhịp và chống lặp

- Nhả từng thread, cách nhau ngẫu nhiên trong `[LAY_BU_GIAN_CACH_MIN_GIAY, LAY_BU_GIAN_CACH_MAX_GIAY]`
  (mặc định 20-60). Thread không có gì để trả lời thì không tốn nhịp.
- Mỗi lần kết nối một lượt; nối lại trong vòng `LAY_BU_KHOANG_TOI_THIEU_PHUT` (mặc định 10) thì không
  xin lại, trừ khi lượt trước dừng dở (như archive).
- Lượt trả lời trễ là lượt chat bình thường, chịu mọi trần/rate-limit hiện có của chat.

### Cấu hình (`tuning-definitions.ts`, hiện trên trang Cấu hình)

| Khóa | Mặc định | Ý nghĩa |
|---|---|---|
| `LAY_BU_ENABLED` | bật | công tắc tắt nhanh |
| `LAY_BU_TRAN_TUOI_GIO` | 48 (tối đa 168) | tin cũ hơn thì bỏ hẳn |
| `LAY_BU_NGUONG_XIN_LOI_PHUT` | 30 | trễ từ mức này mới mở đầu bằng câu vui |
| `LAY_BU_GIAN_CACH_MIN_GIAY` / `_MAX_GIAY` | 20 / 60 | giãn giữa hai hội thoại |
| `LAY_BU_KHOANG_TOI_THIEU_PHUT` | 10 | không xin lại nếu vừa xin |

Tên khóa người làm chốt theo quy ước tên của file đó. Không vào `.env.example` (không phải biến cần đọc
trước khi mở DB).

### Nâng zca-js 2.3.0

- Diff 2.2.0 -> 2.3.0 nhỏ (8 file src): xử lý cmd 551 trong listener, `addReaction` ném khi sai kiểu
  thread, thêm `logout`, `getCloudMessage`. Commit tự lấy phiên bản API lúc login nằm SAU 2.3.0, không
  có trong bản npm.
- Làm thành bước riêng, đầu tiên: `pnpm up zca-js@2.3.0`, typecheck, chạy test chạm zca-js, kiểm
  `minimumReleaseAge` (2.3.0 phát hành 2026-11-14, đã quá 24h). Xóa memory "chờ zca-js 2.2.1".

### Quan sát được

- Log mỗi lượt lấy bù: số trang, số tin nhận, số bỏ vì trùng / quá tuổi / self, số thread đưa vào hàng
  chờ, lý do dừng (hết / timeout / trần trang / mất kết nối).
- Không thêm trang dashboard ở bản này.

## Để người làm quyết

- Tên file, tên hàm, tên khóa cấu hình (theo quy ước repo).
- Cách tách router cụ thể miễn hành vi tin trực tiếp giữ nguyên (test hiện có phải xanh không sửa).
- Timeout trang (archive dùng 8s), trần trang (30), khoảng lệch giữa 510 và 511 (archive 2-5s).
- Có cần `markAsRead`/"đã nhận" cho tin lấy bù hay không - mặc định đi như tin trực tiếp.

## Kiểm chứng

- Test thuần cho lật trang/mốc/timeout với listener giả; test khử trùng (cả nhánh dòng cũ không có
  `msg_id`); test trần tuổi; test hàng chờ (giãn nhịp, chủ đã trả lời, tin trực tiếp chen vào); test lời
  nhắc xin lỗi chỉ xuất hiện khi trễ >= ngưỡng.
- Thử thật trên prod sau deploy: log lượt lấy bù đầu tiên của `minh-triet` (nhớ nâng tạm trần tuổi).

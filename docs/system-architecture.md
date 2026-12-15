# System Architecture - zalo-agent

## Tổng quan

```
Zalo servers <--ws/https--> zca-js (npm lib, unofficial)      [kênh CÁ NHÂN]
Zalo Bot API <--long polling--> src/zalo-bot/                  [kênh BOT]
                                |
                    src/zalo/account-manager.ts   (N account; `loai` quyết định
                                |                  đi nhánh nào - xem "Kênh thứ hai")
              incoming-message-router.ts (cá nhân) | bot-message-router.ts (bot)
                                |
              middleware: allowlist-filter -> (lọc xong mới tốn token)
                                |
              src/zalo/message-turn-processor.ts  (1 lượt: agent -> trả lời -> history)
                                |
                    src/agent/agent-loop.ts       (Vercel AI SDK streamText + tools - MỌI
                                |                  lời gọi LLM đi qua chayStream, KHÔNG còn
                                |                  generateText ở đâu cả; provider theo cấu
                                |                  hình: openai-compatible / Anthropic / Google)
              tools: 15 built-in + tool từ MCP ngoài (theo agent); kênh bot chặn 8 (xem "Kênh thứ hai")
                                |
              middleware: rate-limiter (queue per thread + delay ngẫu nhiên) -> sendMessage
                                |
              conversation/history-store.ts        (node:sqlite, key account_id + thread_id)
```

## Quyết định kỹ thuật chính

| Quyết định | Lý do |
|---|---|
| Dùng zca-js qua npm, không fork | Update lib bằng `pnpm update`; phần reverse-engineer giao thức để lib gánh |
| Vercel AI SDK thay vì SDK provider trực tiếp | Đổi LLM provider = đổi env, không sửa code (mặc định trỏ router proxy 9Router) |
| `node:sqlite` built-in thay better-sqlite3 | better-sqlite3 cần Visual Studio Build Tools trên Windows (Node 24 chưa có prebuilt); node:sqlite đủ cho history, zero native dep. Trạng thái experimental - nếu Node đổi API thì chỉ sửa 1 file `history-store.ts` |
| tsconfig `moduleResolution: Bundler` | `index.d.ts` của zca-js dùng directory import (`export * from "./dist"`) - NodeNext không resolve được types; Bundler khớp cách tsx/esbuild chạy runtime |
| Cookie mã hóa AES-256-GCM, key từ env | Cookie = full quyền tài khoản Zalo; file layout `[iv][authTag][ciphertext]`, mode 0600 |
| Filter trước agent | Tin bị lọc (không @mention, ngoài allowlist, tin của bot) không bao giờ chạm LLM -> không tốn token |
| KHÔNG lách khóa song song bằng tool hosted `{type:"web_search"}` | Đo 2026-12-12: thêm tool đó thì router đi nhánh Responses thường và GPT-6.2 gọi được 2 tool cùng bước, nhưng +4.354 token prompt mỗi request, và hỏi giá vàng thì model TỰ dùng web search của nhà cung cấp (23.227 token) - kết quả web vào thẳng model, bỏ qua lớp bọc nonce, cấu hình Brave và trace. Số đo đầy đủ ở phase 07 của `plans/261212-1955-sua-cach-tra-loi-cua-bot/` |
| `web_search` nhận 1-3 từ khóa, `web_fetch` nhận 1-3 link mỗi lần gọi | 9Router `codex.js` ép `parallel_tool_calls=false` cho model "responses lite" (cả dòng GPT-6, còn nguyên ở 0.6.1): đo trên prod 0/3410 bước gọi nhiều tool. Luật "gọi cùng lúc" vì thế vô hiệu, mỗi trang một bước. Tool nhận mảng thì không phụ thuộc router hay model. `web_fetch` tải song song, mỗi trang `min(trần, 2 x trần / n)` chữ, mỗi trang một khối nonce; `web_search` chạy tuần tự (Brave miễn phí 1 truy vấn/giây). Hỏng một phần thì dòng báo nằm ngoài khối; hỏng hết mới là `ketQuaLoi` |
| Định dạng chữ (màu, đậm, tiêu đề) lưu cột riêng `messages.dinh_dang` | Lịch sử từng chỉ giữ chữ trơn: lượt sau model không biết mình đã tô gì nên "giữ nguyên màu gốc" là đoán mò, và thư mẫu có màu người dùng gửi tới thành chữ trơn. Giờ lưu span `{start,len,st}` (tin bot: span của đoạn đã tới Zalo; tin rtf: `params.styles` đã lọc mã), `content` vẫn chữ trơn cho dashboard / tìm kiếm / khớp nguyên văn. Lúc dựng prompt, `chuCoDinhDang` đổi lại thành cú pháp bot viết (`**`, `<do>`, `# `, "- ") và tự kiểm từng dòng bằng đổi ngược - không khớp thì dòng đó về chữ trơn |
| Thông báo hệ thống của Zalo bị lọc, KHÔNG ghi lịch sử (`zalo-system-notice.ts`) - trừ bình chọn tạo/khóa và nhắc hẹn nhóm, xem dòng dưới | Ghim tin (`webchat` + `msginfo.actionlist`), thẻ `chat.ecard` (kết bạn, sinh nhật, nhắc hẹn nhóm), `group.poll`, `chat.list.action`, `chat.webcontent*`, nhật ký cuộc gọi (`recommened.misscall/calltime/groupcall`) đi chung đường tin nhắn; parser cũ đọc `title` của chúng như chữ người gõ nên bot trả lời vào "X đã ghim tin nhắn" (9 lượt trên prod). Danh sách lấy theo số đếm thật của kho lưu trữ. Danh thiếp (`recommened.user`) thì KHÔNG lọc - thành thẻ `[danh thiếp "Tên" - số điện thoại ...]` (`zalo-contact-card.ts`) |
| Bình chọn (tạo/khóa) và thẻ nhắc hẹn của nhóm VẪN ghi lịch sử, không gây lượt trả lời (`zalo-group-notice-history.ts`, allowlist trả `recordOnly`) | Bỏ hẳn mọi thông báo hệ thống làm bot không biết câu hỏi bình chọn và tên/giờ hẹn khi người dùng hỏi "chốt bình chọn chưa", "mấy giờ họp". Từng lượt bỏ phiếu KHÔNG ghi (mỗi phiếu một tin - tràn lịch sử). Chuỗi do thành viên đặt: làm sạch như tên người gửi nhưng trần 300 ký tự. Allowlist áp như tin thường KHÔNG @ của chính người đó - thông báo không phải đường lách bộ lọc. Dòng thông báo luôn mang nhãn `[chưa xác minh]` (chế độ danh sách) và dòng khóa bình chọn không chép câu hỏi: người đứng tên dòng không chắc là người viết chữ trong đó |
| Lượt có thêm một lần kiểm tin chen SAU BƯỚC CUỐI (`agent-loop.ts`) | Tin chen chỉ chèn được ở ranh giới step, mà 56% lượt chat chỉ có một step: tin tới lúc bot đang viết thành lượt mới ngay sau câu đầu (prod 30 ngày: 49 ca trả lời hai lần). Có tin mới thì chưa gửi bản nháp, chạy lại với bản nháp (nhãn "CHƯA gửi") + tin mới, trần 2 lần; lần nối hỏng thì gửi bản nháp và trả tin về hàng chờ. CHỈ nối khi lượt đầu không gọi tool nào ngoài thả cảm xúc: lần nối chỉ thấy chữ bản nháp, không thấy tool call (đã gửi ảnh/tệp thì có thể gửi lần hai). Không chữa bằng tăng thời gian gộp tin: khoảng cách hai tin trải 3-69 giây. Đo lại 7 ca: cũ 7/7 trả lời kép, mới 0/7 |
| Lỗi provider (quá tải, tràn ngữ cảnh) SAU khi tool đã chạy: chốt bằng các step đã xong, không chạy lại cả lượt | Chạy lại là gọi lại tool đã chạy (có tool gửi tin/gửi file - gửi hai lần) và tốn gấp đôi. Tràn thì lượt chốt dùng nửa ngân sách. Step `finishReason: "error"` (lỗi giữa stream) KHÔNG tính là đã xong - tính vào thì step cuối không có tool, lượt không vào lượt chốt và trả câu rỗng |
| Tool send_file giới hạn `data/shared-files/` | Chặn agent đọc file tùy ý trên máy (vd credentials) qua prompt injection |
| Ghim `zca-js` đúng version (không dùng `^`) | Lib reverse-engineer, minor bump có thể đổi hành vi. Nâng cấp phải là hành động có chủ đích + chạy lại test, không để `pnpm update` nhảy âm thầm |
| Không bọc facade quanh zca-js | Chỉ dùng 8/150+ hàm, phần lớn import là `type API`. Đổi chữ ký hàm thì TypeScript bắt ngay lúc typecheck - thêm tầng trung gian là over-engineering (chỉ đáng khi thêm kênh khác, mà V3 đã chốt không làm) |
| `web_fetch` đi theo chuỗi 2 tầng: tự fetch trước, Jina Reader đỡ sau | Đúng pattern của cả hai repo tham khảo (GoClaw `ExtractorChain`: Defuddle hosted -> bóc in-process; Hermes: Firecrawl gateway -> provider khác). Tầng 1 nhanh, riêng tư, miễn phí và thừa hưởng guard SSRF; tầng 2 render được trang JavaScript và qua được một phần chặn bot. Đo thực tế: `giavang.doji.vn` tầng 1 chỉ ra 11 ký tự (trang render JS) - Jina cứu được 938 ký tự; `vnexpress.net` từ HTTP 406 thành chạy ở tầng 1 sau khi thêm header trình duyệt. Đánh đổi của tầng 2: chậm (1-16s) và URL đi qua bên thứ ba, tắt bằng `WEB_FETCH_FALLBACK_ENABLED`. Jina trả HTTP 200 KỂ CẢ khi trang đích chặn nó nên phải tự soi dòng `Warning: Target URL returned error` |
| Request tự fetch phải mang header trình duyệt | Request trần không header bị nhiều site trả 403/406 (đo được: vnexpress 406, sjc.com.vn 403). Bộ User-Agent + Accept + Accept-Language tối thiểu là qua được phần lớn; site sau Cloudflare vẫn chặn nhưng đó là việc của tầng 2 |
| Cấu hình chuỗi nguồn nằm trong modal mở từ nút Settings TRÊN DÒNG TOOL, không phải khối rời | Bản đầu đặt cấu hình search thành một khối riêng cuối trang Tools - người dùng phản hồi "2 nơi khó hiểu". Theo đúng mẫu "Extractor Chain" của GoClaw: nút Settings nằm trên dòng tool, modal liệt kê các bậc theo thứ tự thử (#1, #2) kèm mô tả và toggle từng bậc. Bậc CUỐI khoá cứng (hiện nhãn "Luôn bật" thay cho toggle) - đó là thứ bảo đảm tool không rơi vào trạng thái "chưa cấu hình" |
| Cấu hình nguồn search nằm trong DB, sửa từ dashboard; DuckDuckGo là lưới đỡ KHÔNG tắt được | Key Brave nhập ở trang Tools (mã hóa AES-256-GCM như key LLM, `env.BRAVE_SEARCH_API_KEY` chỉ là dự phòng khi DB trống) để đổi key không phải sửa file env rồi restart. Chọn Brave mà chưa có key bị chặn ngay ở tầng store nên API và mọi caller khác đều dính cùng luật; mất key thì tự hạ về DuckDuckGo thay vì kẹt ở trạng thái gọi Brave với key rỗng. DDG luôn đứng cuối chuỗi nên web search không bao giờ ở trạng thái "chưa cấu hình" |
| Prompt caching bật bằng MỘT header `x-session-id` ổn định theo thread, không phân nhánh theo provider | Đọc source 9Router (`open-sse/utils/sessionManager.js`): router suy khóa cache theo thứ tự header `x-session-id` -> `body.prompt_cache_key` -> FALLBACK băm text assistant trong request. Client câm thì rơi vào fallback, mà text assistant dài thêm mỗi lượt nên khóa đổi liên tục, cache không bao giờ trúng (đo được `CACHED TOKENS: 0` trên 181k token). Chọn header vì nó là đường CHUNG: `codex.js`/`grok-cli.js` đổ vào `prompt_cache_key`, `claude.js` dùng giữ fingerprint khi cloaking, kiro/antigravity dùng định danh phiên, provider thường bỏ qua vô hại - đổi provider trên router không phải sửa code bot. Khóa băm sha256 chứ không ghép id thô: thread id là định danh người dùng thật, không nên rò vào log của router |
| KHÔNG tự gắn `cache_control` cho đường Anthropic | `open-sse/translator/formats/claude.js` XÓA sạch `cache_control` client gửi lên rồi tự đặt lại (system block cuối ttl 1h, assistant cuối, tools). Client gắn thêm chỉ tốn công - router lo phần đó |
| Lấy ảnh cỡ `normal` từ payload Zalo thay vì `hd`, `HISTORY_IMAGE_CONTEXT_LIMIT` mặc định 1 | Ảnh là khoản token đắt nhất: đo thực tế lượt có ảnh ~12.600 token input, lượt text thuần ~2.600 - chênh lệch ~10.000 chính là 4 tấm ảnh (1 mới + 3 nạp lại từ history), lại nhân với số step vì mỗi step gửi lại cả hội thoại. Zalo đã resize sẵn nhiều cỡ trong payload (`thumb`/`normalUrl`/`href`/`oriUrl`/`hd`) nên chỉ cần đổi thứ tự ưu tiên, KHÔNG cần thư viện resize (sharp cần build native trên Windows). Hermes cũng resize ảnh nhưng ngưỡng 7900px/4MB - họ chống lỗi 400 của API chứ không tối ưu token |
| KHÔNG dùng `reasoningTokens` để kiểm chứng thinking trên đường gpt-5.6-sol | Đo bằng request thật: body ra router CÓ `reasoning_effort: "medium"`, và `executors/codex.js:441` đổi nó thành `reasoning: {effort, summary:"auto"}` cho backend Codex - thinking chạy thật. Nhưng `translator/response/openai-responses.js:474` gọi `buildUsage` mà không truyền `reasoningTokens`, còn `buildUsage` chỉ thêm `completion_tokens_details` khi > 0 - nên client LUÔN thấy 0. Kết luận cũ ở V2.5.3 ("reasoningTokens = 0 tức router nuốt tham số") là sai: router nuốt phần BÁO CÁO, không nuốt tham số |
| Thinking bật qua `LLM_REASONING_EFFORT`, chokepoint duy nhất `reasoning-options.ts` | Không bật thinking, model lướt 50k token nội dung trang một lượt - đối chiếu số vé, đọc bảng đều ẩu (vụ dò vé: dữ liệu đã vào context mà vẫn "chưa lấy được bảng"). Học Hermes: một nơi resolve tham số reasoning cho mọi đường gọi, map theo provider (openai-compatible: `reasoning_effort` chuẩn; anthropic: adaptive thinking + effort). Kiểm chứng bằng reasoningTokens trong log; = 0 khi đã bật tức router nuốt tham số |
| Retry + fallback khi router trả completion rỗng | 9Router có lúc trả HTTP 200 với message trống (0 token) - SDK coi là thành công nên `maxRetries` không retry, bot im lặng bỏ treo người nhắn. `agent-loop` nhận diện chữ ký rỗng (text trống + 0 tool call + 0 token - phân biệt được với lượt "chỉ thả reaction" hợp lệ vốn có tool call + token), tự retry 1 lần, vẫn rỗng thì trả lời fallback. Gốc bệnh ở router, bot chỉ chống chịu |
| Lỗi provider bị router đổi thành chữ `[Error] ...` | `open-sse/translator/response/openai-responses.js` của 9Router đổi sự kiện `error`/`response.failed` của Responses API (Codex) thành chunk `content: "[Error] <thông báo>"` + `finish_reason: stop`, không usage - SDK coi là thành công. Ca thật 2026-11-23: bộ lọc an ninh mạng của OpenAI chặn SAU khi model viết xong (lịch sử có câu nhờ hack tài khoản ngân hàng), 5 tin dính câu lỗi tiếng Anh. `router-error-disguised-as-text.ts` nhận bằng HAI dấu hiệu cùng lúc: chữ có `[Error]` (lần cuối) VÀ step cuối 0 token đầu ra - chỉ dựa vào chữ thì người lạ bắt model gõ "[Error]" là cắt được câu trả lời thật. Còn phần trước thì gửi phần đó; chỉ có câu lỗi thì thử lại 1 lần (CHỈ khi chưa tool nào chạy), vẫn hỏng thì câu dự phòng với `duPhong: "router-chan"` (không ghi lịch sử). Lượt chốt (`runWrapUp`) chưa có lưới này |
| `payload-anomaly-watch.ts` cảnh báo payload lạ | Rủi ro thật không phải zca-js đổi API (TS bắt được) mà là **Zalo đổi tên field** - parser moi payload bằng `any` nên bot chỉ âm thầm ngừng thấy ảnh / ngừng nhận @mention. Tin thiếu `threadId` còn bị bỏ qua không dấu vết. Watcher log warn (throttle 10 phút/loại/account) để lỗi hiện ra thay vì im lặng |
| Mọi lần tải từ URL đi qua `shared/safe-remote-download.ts` | URL của tool `send_file` do LLM quyết, mà LLM đọc tin của người lạ -> prompt injection có thể bảo bot tải `http://127.0.0.1:3900/api/...` hay metadata cloud (`169.254.169.254`) rồi gửi ra chat. Guard chặn IP nội bộ (kiểm cả literal IP trong URL, cả từng hop redirect) và truyền `lookup` đã kiểm vào `http.request` nên socket dùng đúng địa chỉ đã duyệt - chặn luôn DNS rebinding. Đọc theo stream và cắt khi vượt hạn mức, thay vì `res.arrayBuffer()` nạp cả response vào RAM rồi mới kiểm cỡ |
| Rate-limit login tính theo IP socket, chỉ tin `X-Forwarded-For` khi `DASHBOARD_BEHIND_PROXY=true` | Header XFF do client gửi được: đổi giá trị mỗi request là mỗi lần có bucket rate-limit mới -> brute-force password không giới hạn. Khi có proxy thì lấy entry **phải nhất** vì Caddy/Nginx *append* IP client vào cuối chuỗi có sẵn; lấy entry trái nhất (cách hay gặp) chính là lỗ hổng |
| Phiên dashboard lưu bảng `dashboard_sessions` (đổi so với bản HMAC stateless trước đó) | Token tự chứng thực thì logout chỉ xóa cookie phía client - cookie bị lộ vẫn dùng được tới khi hết hạn, và đổi `DASHBOARD_PASSWORD` không đá được phiên nào. Đánh đổi: thêm 1 truy vấn SQLite mỗi request (bảng vài dòng, node:sqlite sync) để logout thu hồi được thật. DB chỉ lưu `sha256(secret)`; cột `password_fingerprint` khiến đổi password là kick sạch phiên cũ |
| File tạm của `send_file` xóa ngay trong `finally`, sweep định kỳ chỉ để bắt file mồ côi | `data/tmp` là nơi trung chuyển, không phải nơi lưu trữ. Sweep 24h một lần chỉ dọn phần sót lại khi process bị kill giữa lượt gửi |
| `LLM_API_KEY` để trống được | Key nhập được ở dashboard (lưu DB, mã hóa) nên bắt buộc lúc boot là vô lý - không cấu hình được từ UI thuần. Thiếu key thì log warn lúc khởi động và lượt agent ném lỗi có hướng dẫn, thay vì `process.exit(1)` |
| Tin của người dùng vào history cả khi lượt agent lỗi | Trước đây `appendMessage` nằm sau `runAgentTurn`: provider chết là tin nhắn biến mất khỏi history, lượt sau bot không biết người ta đã nói gì. Vẫn phải ghi SAU khi agent chạy (agent tự ghép batch vào input, ghi trước thì tin lặp 2 lần) nên dùng cờ ghi-một-lần gọi ở cả 2 nhánh |
| System prompt chỉ bơm NGÀY (không giờ), giờ chính xác qua tool `get_datetime` | Giờ đổi mỗi phút là prompt cache của provider vỡ mỗi phút; chỉ ngày thì cache sống nguyên ngày (pattern GoClaw). Thứ trong tuần do server tính - LLM tự suy thứ từ ngày rất hay sai. Không có dòng ngày model đoán từ training data và trả lời sai ngày hôm nay |
| Web search: chuỗi Brave (khi có key) -> DuckDuckGo (luôn cuối, không key) | Pattern chung của cả GoClaw lẫn Hermes: DDG scraping `html.duckduckgo.com` miễn phí làm fallback bắt buộc nên web search không bao giờ "chưa cấu hình"; Brave free tier 2000 query/tháng cho kết quả tốt hơn, lỗi/hết quota tự rơi về DDG. Provider lỗi trả mảng rỗng cho tool diễn giải, không throw ra agent loop |
| Tool lọc qua HAI lớp giao nhau: agent (`agents.disabled_tools`) và account (`accounts.disabled_tools`) | Cả hai lưu danh sách TẮT thay vì BẬT, để tool mới thêm vào registry tự bật cho bản ghi cũ, không cần migration. Tool dùng được là phần KHÔNG BÊN NÀO tắt: agent khai NĂNG LỰC (agent này biết làm gì), account áp CHÍNH SÁCH (nick này được phép gì). Không bên nào bật ngược lại được bên kia, nên thêm một agent mới không bao giờ nới rộng được quyền của một nick - kể cả agent tạo cẩu thả. Tool tắt không đưa vào schema gửi LLM: không tốn token mô tả, model không biết nó tồn tại, prompt injection không dụ gọi được. Catalog một nguồn ở `tool-registry.ts`, UI đọc qua `/api/tools`. Cùng mô hình chuỗi giao nhau của GoClaw (`internal/tools/policy.go`), khác chỗ Hermes chỉ có lớp nền tảng vì nó chỉ có một agent |
| Ngân sách ngữ cảnh tính bằng TOKEN, không phải số tin (`LLM_CONTEXT_WINDOW`) | Đếm tin không chặn được ngữ cảnh phình vì một tin Zalo dài tùy ý - đo trên dữ liệu thật đã có lượt cộng dồn 184.835 token qua 8 step. Bot chỉ dùng tới 70% trần, chừa cho phần model viết ra và kết quả tool cộng dồn. Vượt thì bỏ ẢNH cũ trước (mỗi tấm bằng cả trăm dòng chữ), rồi mới bỏ tin cũ; không bao giờ cắt tin của lượt hiện tại và không cắt GIỮA một tin (cắt hở sẽ bỏ mất thẻ đóng khối `<noi_dung_ngoai>`). Một hàm `nganSachAnToan` dùng chung cho cắt trước lượt, điều kiện dừng giữa lượt, và lượt chốt - ba chỗ hiểu con số theo hai nghĩa khác nhau từng làm nửa tính năng thành vô dụng |
| Override nhà cung cấp của agent bị BỎ QUA khi lệch cấu hình chung | `apiKey` và `baseUrl` luôn lấy từ cấu hình chung (chưa có key riêng cho từng agent), nên đổi provider mà giữ key cũ nghĩa là gửi khóa của bên này sang endpoint bên kia - lộ credential sang bên thứ ba, và bot câm vì 401. Chặn ở `resolveLanguageModel` (chỗ duy nhất dựng client) chứ không chỉ ở giao diện: bản ghi lệch có thể đã nằm sẵn trong DB, và giao diện không khóa được khi chưa tải xong cấu hình chung |
| `html-to-text` lọc list theo mật độ link, cap fetch nâng lên `WEB_FETCH_MAX_CHARS` (15000) | Lỗi thật vụ dò vé số: trang minhngoc 9438 ký tự text thì 8300 ký tự đầu là menu, cap 8000 cắt đúng trước bảng kết quả -> model thấy toàn menu, tưởng trang không có dữ liệu rồi bỏ cuộc. Tín hiệu Readability tối giản (list nào >= 70% chữ nằm trong link là menu điều hướng, vứt; match list trong cùng trước để gỡ được menu lồng) + decode entity tên (&Ecirc; -> Ê) + ô bảng ngăn bằng " \| ". GoClaw giải cùng bài bằng Defuddle + cap 60000; mình không thêm dependency và để cap 15000 vì mỗi ký tự là token trả tiền |
| Persona có khối "quy tắc tra cứu" chưng cất từ Hermes | Bot có tool nhưng bỏ cuộc ở step 3/8 rồi đẩy việc ngược cho người dùng - đúng failure mode Hermes trị bằng `<tool_persistence>`/`<missing_context>`: thông tin thời sự PHẢI search trước khi nói không biết; trang đầu không có thì thử trang khác/đổi từ khóa; chỉ hỏi ngược người dùng khi tool không lấy được; tool lỗi thì nói thật, cấm bịa. Việc dính tiền (dò vé số, giá) phải nêu nguồn + ngày |
| Tool nhóm theo mức rủi ro read/action | Học từ webhook-safe toolset của Hermes (nguồn không tin cậy chỉ được cấp tool đọc): `read` = tra cứu không tác động, `action` = gửi/sửa trên Zalo. Hiện chỉ để nhóm UI; là nền cho allowlist tool theo thread sau này |
| Câu trả lời dài bị cắt thành nhiều tin, cắt ở ranh giới tự nhiên | Zalo chặn tin dài ở PHÍA SERVER (`error_code 118` "Nội dung quá dài") và zca-js không kiểm gì (`sendMessage.ts` chỉ đếm attachment) - vượt ngưỡng là mất trắng: tin không gửi được, không vào history, lượt đó đốt 175k token ra số 0. `split-long-message.ts` cắt theo thứ tự đoạn văn -> dòng -> hết câu -> khoảng trắng, KHÔNG BAO GIỜ giữa từ; điểm cắt phải lấp >= 50% cửa sổ để không sinh ra đoạn 30 ký tự kèm đoạn 2000. Ngưỡng thật chưa có tài liệu: đo được chính Zalo tự cắt tin dán vào thành đoạn 2613 ký tự (tức trần >= 2613), `zalo-personal` chốt 4000 làm trần cứng và 2000 mỗi đoạn - lấy 2000 cho có biên phòng khi Zalo tính theo byte. Trần 5 đoạn/lượt vì bắn hàng chục tin liên tiếp là hành vi dễ bị đánh dấu spam |
| History chỉ ghi phần ĐÃ gửi được, không ghi nguyên câu trả lời | Gửi hỏng ở đoạn 2/3 mà history ghi đủ 3 đoạn thì lượt sau bot tưởng người dùng đã đọc phần chưa bao giờ tới nơi. Ngược lại thông báo lỗi kỹ thuật thì KHÔNG ghi - nó là thông báo hệ thống, để lại chỉ khiến model neo vào tiền lệ hỏng (đúng bệnh đã trị ở V2.5.2) |
| Lỗi lượt agent phải trả lời người nhắn, không im lặng | Trước đây `catch` chỉ log: provider chết hay Zalo chặn tin là người nhắn thấy chỉ báo "đang nhập" tắt ngóm rồi thôi, không biết nên chờ hay nhắn lại. Dùng chung đúng một câu với nhánh router rỗng để không phải đoán hai thông báo khác nhau nghĩa là hai chuyện khác nhau |
| Báo "đã nhận" cho mọi tin, "đã xem" chỉ cho tin bot xử lý | Bot đọc tin qua listener chứ không mở cửa sổ chat nên Zalo không tự bắn hai sự kiện này - phía người nhắn thấy tin đứng ở "Đã gửi" vĩnh viễn, trông như bot chết. Bám nếp client thật: `sendDeliveredEvent(false, ...)` ngay khi tin về (kể cả tin sắp bị lọc, client thật cũng báo nhận tự động), `sendSeenEvent` khi bot bắt đầu xử lý (giống người mở hội thoại ra đọc). Tin passive-listen KHÔNG báo đã xem: báo xem rồi im lặng khiến người nhắn tưởng bot đang soạn trả lời. Cả hai fire-and-forget như auto-react |
| Mọi response tải về đều giải nén theo `content-encoding` | `node:http` không tự thêm `Accept-Encoding` và cũng không tự giải nén (khác `fetch`/undici), nhưng nhiều site nén gzip kể cả khi không được hỏi - đo được znews.vn trả `content-encoding: gzip` với request không hề khai. Code cũ `.toString("utf-8")` thẳng vào buffer nén nên web_fetch đẩy 46.066 ký tự rác nhị phân vào context (tienphong 19.680), vừa đốt token vừa mất nguồn, mà rác thì dài nên ngưỡng "quá ít chữ" không kích hoạt được lưới đỡ Jina. Sau khi vá: znews ra 10.853 ký tự bài báo thật. Khai luôn `Accept-Encoding` như trình duyệt (bớt một tín hiệu bot) và chặn zip bomb bằng `maxOutputLength` - cap ở tầng stream chỉ đo dữ liệu NÉN, không cứu được file 1MB bung thành hàng GB |
| Ảnh nhận được lưu file `data/media/`, không nhét base64 vào SQLite | URL ảnh Zalo có hạn dùng, còn history chỉ lưu text -> trước đây bot không xem lại được ảnh cũ. Giờ `media-store` lưu file + cột `messages.images` trỏ tới; ảnh nén lại về JPEG cạnh dài 1536px trước khi lưu (ảnh điện thoại 3.700-8.300 token mỗi tấm còn ~2.000), agent nạp lại ảnh lịch sử theo NGÂN SÁCH TOKEN (mới về cũ, trần số tấm `HISTORY_IMAGE_CONTEXT_LIMIT`). File quá `MEDIA_RETENTION_DAYS` (7 ngày) bị dọn, history tự rơi về text `[gửi kèm N ảnh]`. Lưu ý: ảnh nằm plaintext trên đĩa (khác cookie có mã hóa) - `data/` đã gitignore |
| Vision phân loại 4 trạng thái `vision\|no-vision\|combo\|unknown`: auto tra `GET {baseUrl}/models` đọc `capabilities.vision` + `owned_by: "combo"`, cache 10 phút theo baseUrl | Model không vision mà vẫn đính ảnh: qua 9Router thì router lột ảnh thay bằng placeholder (bot "mù" không báo trước, base64 vẫn tốn băng thông), endpoint khác thì HTTP 400 chết lượt. `/v1/models` của 9Router trả capabilities cho từng model (cùng nguồn icon con mắt trên UI router) - hỏi router thay vì bảng tay. Combo nhận diện được qua `owned_by` nhưng KHÔNG lộ thành viên (`/api/combos` 401 kể cả kèm key - đã test) -> đi native như model đọc ảnh (đã bỏ chế độ hybrid cùng model phụ); thành viên mù từ chối ảnh thì lùi blind. Model lạ -> unknown -> coi như CÓ vision (lạc quan, giữ hành vi cũ). Anthropic trực tiếp luôn true. on/off ép tay cho endpoint câm (LM Studio, vLLM). Kiểm chứng sống trên instance thật: đủ 4 nhánh ra đúng |
| Đọc ảnh CHỈ bằng model chính: bỏ model phụ mô tả ảnh (sidecar), bỏ chế độ describe/hybrid, bỏ tool `read_image`/`chep_chu_anh` (2026-12-14) | Model phụ thêm 12-17 giây mỗi ảnh mới trước mỗi lượt, và bản mô tả đọc sai tên riêng dắt model chính chép theo (ca 2026-12-12: model phụ `gpt-6.1-terra` chép "Tĩnh" thành "Tịnh" 6/6). Model chính nhìn thẳng pixel: mỗi ảnh đi NGAY TRƯỚC dòng chữ của tin đó (`phan-cua-tin-nguoi-dung.ts`), tấm trong chùm mang nhãn "ảnh i/n của chùm #XXXX", ảnh của tin được trả lời gắn trước dòng tin (kể cả ngoài cửa sổ lịch sử) và chỉ kèm một lần mỗi request. Hai tool "nhìn kỹ lại" không còn lý do tồn tại: ảnh đã nằm trong lượt. Luật chép nguyên văn (theo nét, đánh dấu (?), không emoji) giữ ở persona. Đổi lại mất phép so hai người đọc của `chep_chu_anh` - đo trên ảnh giả `chep-bang-trong-anh-de-copy`, xem số ở CHANGELOG |
| Chế độ đọc ảnh của model chính (Tự dò / Bật / Tắt) nằm ở trang Providers, cạnh ô model, kèm badge "Đọc ảnh trực tiếp" / "Không đọc được ảnh" | Hết model phụ thì đọc ảnh là một thuộc tính của MODEL CHÍNH, không còn là chuỗi hai bước ở trang Tools. `/api/vision` chỉ còn GET/PATCH `mode`, trả kèm `imageMode` (native/blind) đang hiệu lực. Bảng `image_descriptions` và 3 khóa `vision_sidecar_*` (có API key) xóa lúc boot - không để khóa mồ côi trong DB |
| Mọi ô nhập secret phải có đường XÓA riêng, không dựa vào nút Lưu | Cả key Brave lẫn key model phụ đọc ảnh (nay đã bỏ) đều quy ước "ô trống = giữ key cũ" (để đổi cấu hình khác không phải nhập lại key), nên nút Lưu KHÔNG BAO GIỜ gửi được chuỗi rỗng - key nằm lại DB vĩnh viễn dù người dùng đã xóa hết các ô khác. Đã dính đúng lỗi này 2 lần ở 2 chỗ. Nút xóa riêng + confirm (mất key thật, phải xin lại từ nhà cung cấp); backend đã sẵn sàng từ đầu (`braveApiKey: ""` xóa row), thiếu mỗi đường gọi từ UI |
| Tin của lượt dựng TỪNG message `user` y hệt dòng lịch sử (không dồn một message), lượt nhiều tin có dòng ĐUÔI "lượt này gồm N tin... trả lời đủ" ở tin cuối | Dồn một message thì lượt sau dựng lại thành N message - lệch tiền tố ngay đầu lượt, mất cache cả phần ảnh (chùm 50 tấm). Tách từng message thì model không biết tin nào đang chờ: đo model thật, "ảnh A + cho mình mã phiếu" rồi "ảnh B + tên chủ thẻ là gì" thì chỉ đáp câu cuối (2/2). Dòng đuôi `ghiChuLuotNhieuTin` chữa (3/3) mà chỉ phần đuôi lệch với lượt sau. Đánh dấu ở tin ĐẦU thì mọi thứ sau đó lệch tiền tố - đừng |
| Lịch sử gửi model là cửa sổ NEO (`threads.history_anchor_id`), mốc dời theo bậc cùng lúc với tóm tắt | N tin mới nhất là cửa sổ TRƯỢT: đầu request đổi mỗi lượt nên router không trúng cache (đo: nối thêm trúng ~85% kể cả ảnh, trượt còn 2.688 token). Neo: mọi tin từ mốc tới nay; quá 2N dòng thì mốc về còn N, ngay trước bước tóm tắt để bản tóm tắt phủ đúng phần vừa rời cửa sổ - cache chỉ mất một lần mỗi bậc. Lúc đọc tự nhảy khi quá 3N (mốc cũ/hỏng) |
| Reactive fallback: lượt đính pixel bị provider từ chối 4xx -> dựng lại input blind thử lại 1 lần + cache âm 10 phút | Đường chết còn lại sau auto-detect: endpoint ngoài 9Router không khai capability -> unknown -> đoán lạc quan là có vision -> model mù trả 400 -> trước đây chết lượt, người nhắn nhận "trục trặc kỹ thuật". Giờ bắt đúng chữ ký "4xx + lượt có part ảnh" (loại 401/403 sai key, 429 quota, 5xx tạm thời - SDK maxRetries đã lo), `markModelNoVision` ghi nhớ để các lượt sau đi thẳng blind không đâm đầu lại. Anthropic không bao giờ bị đánh dấu (Claude đều có vision, 4xx ở đó là chuyện khác). Combo qua 9Router thường không đi đường này - router lột ảnh êm không lỗi |
| Mọi ảnh đi qua MỘT hàng đợi lưu ảnh TUẦN TỰ cả máy (`luu-anh-nhan-duoc.ts`): việc của lượt trước việc nền, chỉ CDN Zalo + https + hạn chót tổng, nén lại MỌI ảnh trong tiến trình con | Tải + giải mã song song thì một thành viên nhóm thả chục ảnh dạng tệp 45 MB là vượt container 768 MB, chết mọi account (rà soát tái hiện). Nén lại cả ảnh nhỏ: byte rác mang đầu ảnh hợp lệ gửi thẳng thì provider từ chối và bot tự đánh dấu "không đọc được ảnh" 10 phút cho mọi account. Model chính không đọc ảnh (`no-vision`) thì blind + dặn nói thật. Ngoại lệ: ảnh kênh bot (link do MÁY CHỦ Zalo đặt qua long polling) không bó host CDN vì prod chưa có ảnh bot nào để biết host; vẫn chặn IP nội bộ |
| Bot TỰ DỰNG file .docx/.xlsx, model chỉ cấp nội dung có cấu trúc - KHÔNG chạy code model sinh ra | Đo thật: LLM API chỉ trả text, không có kênh file (cả DeepSeek trực tiếp lẫn qua 9Router, message chỉ có `role` + `content`). IDE code tạo được file vì IDE CHẠY code model viết ra - đường đó với bot Zalo là RCE qua prompt injection: bot đọc tin người lạ, không ai duyệt lệnh. Hermes có `code_execution_tool` + sandbox docker/modal, GoClaw có `credentialed_exec` + `exec_approval` - cả hai dựa trên tiền đề người dùng tin agent và ngồi ngay đó, không áp được. Tool ở đây chỉ nhận DỮ LIỆU qua schema Zod hẹp |
| Know-how định dạng nằm trong RENDERER, không nằm trong prompt | Skill `docx`/`xlsx` của Anthropic (GoClaw và Hermes đều adapt lại) chứa hàng trang quy ước - đó mới là thứ làm file "đẹp", không phải model giỏi. Nhét vào renderer thì chất lượng CỐ ĐỊNH kể cả chạy model rẻ, khác IDE nơi model tự viết code nên chất lượng dao động theo model. Gotcha đã kiểm chứng bằng đọc ngược XML: dual width DXA (PERCENTAGE vỡ ở Google Docs), ShadingType.CLEAR (SOLID render nền đen), bullet qua numbering config (chèn ký tự bullet thô thì Word không nhận là danh sách), tách xuống dòng thành nhiều Paragraph |
| .xlsx dùng `exceljs` dù nặng gấp 12 lần `write-excel-file`, và KHÔNG cài LibreOffice | File .xlsx lưu công thức ở `<f>` và kết quả đã tính ở `<v>`. Excel mở lên tự tính nên không cần `<v>`, nhưng MỌI công cụ xem trước (Zalo, Drive, Outlook) chỉ đọc `<v>` - thiếu là ô hiện TRỐNG. Đo: `write-excel-file` 0/3 ô có `<v>` và còn ghi thừa dấu bằng trong `<f>` (sai ECMA-376), `exceljs` 3/3. Skill Anthropic giải bằng chạy LibreOffice recalc; bot tự tính result được vì chính nó sinh ra dữ liệu, tiết kiệm ~1GB dependency + 1-3 giây mỗi lần gọi tiến trình con. Đổi lại chỉ hỗ trợ 2 phép bot tính được: nhân 2 cột, SUM một dải |
| Tool tạo file TỰ GỬI luôn, và câu trả về dặn model đừng gửi lại | Pattern `deliver` của GoClaw (`filesystem_write.go`): file tự động gửi kèm câu "do NOT send it again via message tool" + `DeliveredMedia.Mark()` chống trùng. Không dặn thì model rất dễ gọi tiếp `send_file` và người dùng nhận 2 lần. Tách 2 bước cũng tốn thêm một lượt gửi lại toàn bộ hội thoại (bài học token V2.5.4), và file nằm ở thư mục tạm mà `send_file` chỉ nhận shared-files hoặc URL |
| Đọc file OOXML trong test phải đi qua CENTRAL DIRECTORY | Có thư viện ghi zip kiểu streaming: local file header để `compSize = 0` (flag bit 3, kích thước thật nằm ở data descriptor SAU dữ liệu). Đọc theo local header ra dữ liệu RỖNG - và test dựa vào đó sẽ XANH một cách vô nghĩa vì không có gì để so. `read-zip-entry.ts` tự viết bằng node:zlib, không thêm dependency |
| Zalo không chặn .docx/.xlsx (đã đo, không suy đoán) | `zca-js` kiểm `restricted_ext_file` - danh sách CẤM do server Zalo trả về lúc login, chạy ở client trước khi chạm mạng. Thử thật bằng session bot (chỉ upload, không gửi tin cho ai): `.exe` bị chặn, `.docx`/`.xlsx` qua được. Nên không phải đổi hướng sang PDF |
| Tool `create_image` XIN SSE bằng header `Accept: text/event-stream`, KHÔNG dùng `?response_format=binary` dù binary nhẹ hơn 15 lần | Router nằm sau Cloudflare, mà Cloudflare cắt kết nối bằng HTTP 524 khi origin im lặng quá lâu. Đường không stream chỉ trả byte đầu tiên LÚC VẼ XONG nên vẽ lâu là chết. Đo cùng một prompt chạy song song: binary byte đầu sau **125.4s -> HTTP 524**, SSE byte đầu sau **1.8s -> HTTP 200**, xong ở giây 62.7. Đã dính thật trên Zalo: 2 lần gọi liên tiếp đều 524, người dùng không nhận được ảnh nào. Đổi lại tốn ~2.5 lần băng thông (504 KB so với 199 KB - base64 cộng event tiến độ) - đáng, vì đường kia có lúc không ra được ảnh. Client vẫn đọc được JSON thường và bytes thô: chỉ provider codex mới stream, endpoint khác nhận header rồi trả JSON như cũ. `IMAGE_GEN_TIMEOUT_MS` KHÔNG cứu được ca này vì Cloudflare cắt trước |
| Thang cỡ chữ chỉ dùng SỐ NGUYÊN, và chữ nhỏ phải giãn dòng >= 1.5 | Đo trên dashboard thật: 13 cỡ chữ khác nhau, nhiều cặp cách nhau 0.5px (10/10.5, 11/11.5, 12/12.5, 13/13.5). Mắt không phân biệt nổi nửa pixel nên chúng không tạo thứ bậc gì, chỉ làm mọi thứ trông lệch nhẹ khắp nơi. Gộp về 11/12/13/14/15/17. Về giãn dòng: chữ 12px đang để `text-xs` của Tailwind (16px, tỉ lệ 1.33) - quá chật cho TIẾNG VIỆT vì dấu xếp chồng lên nhau (ế, ộ, ữ, ằ) nên cần rộng hơn tiếng Anh chứ không phải hẹp hơn. Font Be Vietnam Pro giữ nguyên: đã kiểm tra nó tải đúng đủ 4 weight, và nó vốn thiết kế cho tiếng Việt |
| Modal settings phân vùng bằng TƯƠNG PHẢN NỀN (vùng xám nhạt, ô nhập trắng nổi lên), ba cấp bậc khác nhau về KIỂU chứ không phải về cỡ | User phản hồi "rối mắt" qua BA vòng, mỗi vòng lộ một tầng nguyên nhân. (1) Cỡ chữ: 13 cỡ lệch nhau 0.5px - sửa xong vẫn rối. (2) Cấu trúc: khung lồng khung (8 viền cho 4 ô nhập) và tiêu đề bậc 14px/500 đứng cạnh nhãn ô 13px/500 - chênh 1px cùng độ đậm, mắt không biết cái nào chứa cái nào; đổi tiêu đề bậc thành nhãn nhóm (11px VIẾT HOA giãn chữ màu nhạt), bỏ viền bậc, ngăn bằng đường kẻ mảnh - user VẪN "chưa thấy phân cách". (3) Đường kẻ 1px màu #e4e8ef trên nền trắng là quá mờ: đổi sang mỗi bậc một vùng `bg-tile` không viền - tương phản nền tách vùng rõ tức thì mà không thêm nét nào, ô nhập trắng cũng tự nổi lên. Bài học: phân cách phải đủ ĐẬM để người không chủ tâm tìm vẫn thấy; đường kẻ mảnh chỉ đẹp với người đã biết nó ở đó. Kèm theo: chú thích cắt xuống mức một dòng, và tránh ký hiệu `~` trước số ở cỡ chữ nhỏ (render nhìn thành dấu trừ, "~1 phút" đọc ra "-1 phút") - viết chữ "khoảng" |
| Ô nhập trong modal BẮT BUỘC có nhãn, không dựa vào placeholder | Ba ô trong modal đọc ảnh chỉ có placeholder: điền xong là placeholder biến mất, không còn gì cho biết ô nào là Base URL, ô nào là Model. Modal vẽ ảnh lại có nhãn đầy đủ - hai modal cạnh nhau hai kiểu. Gom vào `ModalField` dùng chung (nhãn + `htmlFor` + chú thích tùy chọn). Chú thích chỉ dùng khi nói điều KHÔNG suy ra được từ nhãn: đo trên modal cũ chú thích chiếm 61-69% số chữ, phần lớn là nhắc lại thứ nhãn hoặc subtitle đã nói - `description` của ChainStep thành tùy chọn vì subtitle modal đã mô tả nguyên chuỗi rồi |
| Log ghi ra FILE xoay vòng (pino-roll), không lưu SQLite như trace | Trước đó log chỉ ra stdout: đóng terminal là mất sạch, trên VPS không còn gì để lần lại. Chọn file chứ không SQLite KHÔNG phải vì hiệu năng (bot cá nhân vài tài khoản, volume rất thấp, SQLite thừa sức) mà vì ĐỘ BỀN của chính đường ghi log - log là thứ tuyệt đối không được hỏng, vì lúc cần nó nhất là lúc mọi thứ khác đang hỏng; ghi file không phụ thuộc DB. Hai target hai mức: terminal theo `LOG_LEVEL` (gọn để đọc lướt), file ở `trace` nhận hết kể cả debug (đủ, vì lúc cần tới là sự cố đã xảy ra, không quay ngược bật debug được). Mức GỐC của logger phải hạ xuống `trace` - để nguyên `info` thì dòng debug bị chặn ngay từ đầu và target file không bao giờ nhận được |
| Trace từng step agent lưu vào SQLite + xem trên dashboard, KHÔNG đẩy sang dịch vụ trace ngoài | Bản đầu chỉ log `toolResults` nên bot trả lời sai là phải suy luận ngược: vụ dò vé số "toàn bộ chẩn đoán phải đi đường vòng qua DB + tái hiện tay", vụ `imageIndex` phải đoán từ câu lỗi. Giờ mỗi step ghi đủ: model nói gì, gọi tool nào với THAM SỐ gì, `warnings` (chỗ nhà cung cấp báo tham số bị âm thầm bỏ qua - đúng loại lỗi đã dính 2 lần), usage riêng từng step. Chọn SQLite thay vì Langfuse/OTel không phải vì chúng kém: trace chứa NGUYÊN VĂN tin nhắn của người thật, đẩy lên SaaS là đẩy hội thoại của họ ra khỏi máy - quyết định về quyền riêng tư chứ không phải kỹ thuật; còn tự nuôi Langfuse (cần cả Postgres lẫn ClickHouse) thì nặng hơn cả con bot. Bảng `agent_steps` phình nhanh nhất DB nên dọn cùng nhịp media |
| `reasoning` (model suy nghĩ) CÓ hay KHÔNG là do MODEL, không phải do code | Đo thật qua router: DeepSeek trả nguyên chuỗi suy nghĩ kể cả khi không stream (`reasoning_content` + `reasoning_tokens`); OpenAI `gpt-5.6-sol` không trả gì khi không stream, có stream cũng chỉ một dòng nhãn tóm tắt kiểu "**Explaining simple arithmetic steps**" - họ cố tình không phơi chain-of-thought. `@ai-sdk/openai-compatible` đã tự map `reasoning_content` thành reasoning part nên code chỉ việc đọc `step.reasoningText`. Nghĩa là muốn soi model nghĩ gì thì phải đổi sang DeepSeek, không phải sửa code |
| `cx/gpt-5.5-image` KHÔNG phải model vẽ ảnh - nó là GPT-5.5 kèm tool `image_generation`, và nó TỰ THIẾT KẾ | Đọc `imageProviders/codex.js` hàm buildBody: router bóc đuôi `-image` (`stripImageSuffix`) rồi gọi model chat với `instructions: ""`, `input: [{role:"user", content: <prompt>}]`, `tools:[image_generation]`, `tool_choice:"auto"`. Nghĩa là trong đường ống có HAI model, và cái thứ hai đọc prompt như tin nhắn người dùng rồi tự quyết bố cục/màu/nội dung. Stream cũng lộ ra điều này: có `response.output_item.done` TRƯỚC lúc vẽ và `response.output_text.delta` sau khi vẽ. Hệ quả trực tiếp ở dòng dưới |
| Mô tả tool CHỈ nói điều có lý do CHỨC NĂNG, tuyệt đối không kê đơn thẩm mỹ | Đã từng nhét vào mô tả tool một "brief thiết kế 5 mục" kèm ví dụ cụ thể (chữ bên trái, minh họa bên phải, nền navy chuyển tím than, điểm nhấn cyan). Model chép y ví dụ nên MỌI ảnh ra một khuôn - và còn xấu hơn trước. Đo đối chứng: gửi prompt TRẦN TRỤI (đúng câu người dùng gõ, không gợi ý gì) 3 lần cho ra 3 thiết kế khác hẳn nhau, đều dày dặn chuyên nghiệp, GPT-5.5 còn tự nghĩ thêm cụm icon kèm chữ tiếng Việt mà không ai bảo. Brief chỉ trói tay nó. Giữ lại đúng 3 thứ có lý do chức năng: chữ người dùng phải chép nguyên văn (không thì ảnh ra chữ bịa), tỉ lệ phải nói trong prompt (API không có tham số kích thước), và trung thành với ý người dùng - họ không nói phong cách thì ĐỪNG tự bịa ràng buộc. Bài học chung: gu thẩm mỹ của người viết code lọt vào mô tả tool là mọi ảnh của mọi người dùng đều dính |
| Gửi `quality` cho tool vẽ (mặc định `high`), không để provider tự chọn | Tham số này đi thẳng vào cấu hình `image_generation` của provider. Không gửi thì nó dùng mức thấp hơn. Đo A/B cùng prompt: `high` ra ảnh giàu chi tiết hơn hẳn (khối phát sáng, lớp sóng hạt, nhiều tầng biểu đồ) mà KHÔNG chậm hơn (50s so với 60s). Đây là tham số ĐỔI TIỀN LẤY CHẤT LƯỢNG - nhà cung cấp thường tính phí cao hơn ở mức này, nên để chỉnh được bằng `IMAGE_GEN_QUALITY`. Lưu ý dễ nhầm: dropdown "Instant/Medium/High" trên ChatGPT web KHÔNG phải cái này - đó là mức suy nghĩ của model CHAT (tương đương `LLM_REASONING_EFFORT`), không chạm tới tool vẽ |
| Prompt vẽ ảnh phải CHÉP NGUYÊN VĂN chữ người dùng đưa, không tóm tắt thành chủ đề | Mô tả tool bản đầu chỉ dạy tả phong cách (chủ thể, ánh sáng, tông màu) nên với yêu cầu e-magazine từ một bài viết, model rút gọn cả bài thành "Chủ đề thiền Phật giáo tại TP. Hồ Chí Minh" - ảnh ra sẽ toàn chữ bịa thay vì chữ người dùng cần. Giờ mô tả bắt đặt từng phần trong ngoặc kép kèm vai trò (TIÊU ĐỀ / ĐOẠN MỞ / TRÍCH DẪN). Kiểm chứng: prompt 700 ký tự chép nguyên văn cho ra trang e-magazine đúng từng câu, đủ dấu tiếng Việt. Log thêm `promptChars` vì nhìn 200 ký tự đầu không phân biệt được "chép nguyên văn" với "tóm tắt" |
| Ảnh gốc để SỬA nằm ở trường `image` (data URI), không phải `ref_image`; và KHÔNG gửi `size` | Tên trường lấy từ source 9Router (`imageProviders/codex.js` đọc `body.image`/`body.images`) rồi kiểm chứng bằng gọi thật - sai tên thì provider bỏ qua âm thầm, vẫn ra ảnh nhưng là ảnh VẼ MỚI chứ không phải bản sửa. Sửa ảnh là sửa thật: gửi ảnh mèo + "đổi mũ thành beret đỏ" thì mũ đổi còn mèo/sách/đèn giữ nguyên từng pixel. `size` thì ngược lại - model BỎ QUA: xin `1024x1024` hai lần nhận về `1024x1536` rồi `1536x1024`, nên không gửi và không hứa với người dùng là chỉnh được kích thước (muốn dọc/ngang phải nói trong prompt) |
| Endpoint vẽ ảnh trả lỗi theo HAI hình dạng khác nhau - parser phải chịu được cả hai | Đo thật: `400` trả `{"error":{"message":"..."}}` (error là OBJECT) còn `401` trả `{"error":"API key required..."}` (error là CHUỖI). Parser chỉ đọc `error.message` sẽ hiện `undefined` cho người dùng đúng lúc họ cần biết nhất là sai key. Có test hồi quy khẳng định câu lỗi không chứa `undefined` |
| `create_image` nhắn "đang vẽ..." TRƯỚC khi gọi provider, và chỉ nhắn sau khi đã qua cửa kiểm trần | Đo thật 4 lần: 63-69 giây mỗi ảnh. Im lặng ngần ấy thời gian thì người nhắn tưởng bot lơ rồi nhắn lại - vừa khó chịu vừa đẻ thêm một lượt agent. Nhưng nhắn trước khi biết có vẽ được không là hứa lèo, nên thứ tự bắt buộc là: kiểm cấu hình -> nạp ảnh gốc -> kiểm trần -> nhắn -> vẽ. Test khẳng định đúng thứ tự này. Chỉ báo "đang nhập" không thay được: nó tự tắt sau 2 phút và không nói được lý do chờ |
| Trần vẽ ảnh tách riêng khỏi trần tạo file, phần đếm dùng chung `shared/hourly-rate-limit` | Hai tool khác hẳn về giá: dựng .docx chỉ tốn CPU của mình, còn mỗi ảnh là một lần TRẢ TIỀN cho nhà cung cấp - trần ảnh là trần tiền chứ không phải trần CPU. Nhưng phần đếm thì giống hệt và phần khó không phải chuyện đếm mà là chuyện DỌN (giữ entry cho mọi thread từng nhắn là rò rỉ bộ nhớ - hồi quy V2.4), nên tách factory dùng chung thay vì chép: bản sửa cho chỗ này sẽ không bao giờ tới chỗ kia. Lỗi provider VẪN tính vào trần, không thì spam retry đốt quota thoải mái |
| Model vẽ ảnh phải gõ tay, không tự dò được như khả năng đọc ảnh | `/v1/models` của 9Router trả 22 model chat và KHÔNG model nào có `imageOutput` - model vẽ ảnh nằm ở registry Media Providers riêng. Nên không copy được mẹo auto-detect capability của vision. Bù lại bằng nút "Vẽ thử 1 ảnh" trong modal: khác nút Test của model phụ đọc ảnh trước đây (ảnh 1x1, gần như miễn phí), nút này vẽ thật nên mất ~1 phút và tính phí - nhưng đó là cách DUY NHẤT chứng minh tên model đúng |
| Lượt agent MỞ row `agent_turns` trước khi chạy, chốt usage sau | Ghi row sau khi lượt xong thì lượt NÉM LỖI không có id: trace của các step đã chạy bị vứt (chạy tốt 5 step rồi step 6 gặp 500 là mất sạch manh mối), và log trong lượt không mang nổi correlation id nên hai lượt liên tiếp cùng thread chỉ phân biệt được bằng timestamp. Đo trên bản sao DB thật: schema nhận INSERT 2 cột (mọi cột số DEFAULT 0), giá 2.1ms INSERT + 1.9ms UPDATE cho lượt dài hàng chục giây. Row mồ côi khi process bị kill KHÔNG lên trang Trace vì `recentAllStmt` vốn đã `JOIN agent_steps` - hàng phòng thủ có sẵn, không phải viết thêm. Đổi lại Overview đếm thừa 1 lượt 0 token mỗi lần bị kill |
| Mảng `trace` do CALLER sở hữu, truyền VÀO `runAgentTurn` | Trả trace về ở cuối hàm nghĩa là đường ném lỗi làm nó rơi theo stack - mất đúng lúc cần nhất. Truyền vào thì `catch` bên ngoài còn đủ những step đã chạy. Chọn cách này thay vì nhét trace vào error object: không phải bịa thuộc tính lên Error, và test được bằng cách đọc thẳng mảng của mình |
| Seam `resolveModel` để test tiêm model giả | Không có seam thì mọi nhánh của vòng lặp - retry glitch, bỏ pixel khi 4xx, lượt chốt khi chạm trần - đều phải gọi provider thật, tức là không bao giờ được test. Cùng nếp đã có với `persistBatchImages` (tiêm downloader) và `web-search-providers` (tiêm fetch). Lưu ý khi viết mock: `usage` của `LanguageModelV4` là cấu trúc LỒNG (`inputTokens.total`), không phải ba số phẳng như `result.totalUsage` mà agent-loop đọc - dựng sai tầng thì mọi số về 0 và lượt hợp lệ bị chấm nhầm là glitch router |
| Luật dùng tool nằm ở `persona-tool-rules.ts`, gate theo tool ĐANG BẬT | Persona nền dạy luật cứng thì tắt "Vẽ ảnh AI" trên dashboard vẫn kéo theo 4 dòng dạy viết prompt vẽ ảnh - đo được 1163 ký tự mỗi lượt, lại mâu thuẫn với chính prompt (bảo bot đừng hứa việc ngoài danh sách rồi dạy nó cách làm đúng việc đó). Theo `hermes-agent/agent/system_prompt.py` ("only inject when the tools are loaded"): chữ luật ở module prompt riêng, gate bằng tên tool lúc ghép. KHÔNG gắn vào `tool-registry.ts` - registry còn phục vụ API dashboard, đẩy chữ prompt sang trình duyệt là thừa. Đo trên bản sao cấu hình THẬT (env test cho số đẹp hơn thực tế vì chưa cấu hình endpoint vẽ ảnh): 3186 ký tự chuyển từ luôn-có-mặt sang có-điều-kiện. Account đang bật đủ 12/12 tool nên prompt vẫn 6600 - chưa lời token nào, mới chỉ đúng đắn. Tắt Vẽ ảnh AI thì còn 5566, tắt hết tool còn 2204 |
| `stripHtmlTags` ở `html-to-text.ts`, không ở `web-search-providers.ts` | Module bóc chữ (thuần) đi mượn hàm của module gọi mạng (có logger) là cạnh phụ thuộc ngược chiều, và logger đọc `DATA_DIR` lúc nạp module - đủ để test của một file thuần đẻ ra file log trong `data/` production. Sửa gốc bằng cách trả hàm về đúng nhà thay vì thêm `setupTestEnv` cho test |
| `turnId` bám log bằng AsyncLocalStorage + `mixin` của pino, không bằng child logger | Child logger chỉ phủ module nào cầm đúng cái logger đó. Đo trên lượt thật (turn 65): 11 dòng có turnId, 3 dòng KHÔNG - chúng của `web-fetch-tool` vốn tự tạo logger riêng, và còn 5 module như vậy. Luồn `turnId` qua chữ ký hàm thì `searchWeb(query, opts)`/`fetchViaJina(url)` phải nhận thêm tham số chẳng liên quan gì tới chúng. ALS giữ ngữ cảnh qua await nên `logger.ts` chỉ cần đọc trong `mixin` là mọi dòng tự có, kể cả tool thêm mới sau này. Test khẳng định hai lượt chạy xen kẽ không lẫn id của nhau - đúng ca mà biến module sẽ sai. BẪY: `mixin` PHẢI trả BẢN SAO mới mỗi lần - `defaultMixinMergeStrategy` của pino (`lib/proto.js`) làm `Object.assign(mixinObject, mergeObject)`, tức ghi đè vào chính object mình trả về, nên trả thẳng object trong ALS thì mỗi dòng log lại nhét trường của nó vào đó vĩnh viễn. Đã lọt ra lượt thật: một dòng `web-fetch` phình lên 28 trường mang theo cả `text`/`reasoning`/`toolResults` của dòng trước - vừa rác vừa rò nội dung tin nhắn sang dòng chẳng liên quan, mà `readRecentLogs` chỉ đọc 4MB cuối nên dòng phình ăn mất cửa sổ đọc |
| Cột `agent_steps.attempt` | Lượt retry (router rỗng) và lượt dựng lại không kèm pixel đều đánh số step lại từ 1, nên trace một lượt ra 1,2,3 rồi 1,2,3; xếp theo `step_number` đọc thành 1,1,2,2,3,3 và trông y hệt model lặp vô hạn. ALTER mặc định 1 nên dòng cũ vẫn hợp lệ. Badge trên UI chỉ hiện khi > 1 - dán "lần 1" lên mọi step chỉ làm nhiễu |
| `cachedTokens = 0` KHÔNG kết luận được gì (sửa lại nhận định cũ) | Ghi chép cũ nói "executor cx/ không trích usage" - đọc source thì NGƯỢC LẠI: `translator/response/openai-responses.js:472` CÓ đọc `input_tokens_details.cached_tokens`. Chỗ nhầm là lấy kết luận đúng về `reasoningTokens` (dòng 474 quả thật không truyền nó) rồi suy rộng sang cache. Sự thật ở `translator/concerns/usage.js:5`: `buildUsage` chỉ thêm `prompt_tokens_details` khi > 0, nên "upstream báo 0 lần trúng" và "upstream không báo trường này" về tới client giống hệt nhau. `> 0` là bằng chứng chắc chắn cache trúng; `= 0` phải soi dashboard 9Router mới biết |
| Tool `schedule_task` KHÔNG nhận chuỗi datetime, chỉ nhận `{date,time}` rời hoặc `{inMinutes}` | Chuỗi naive kiểu `"2026-08-01T15:00"` qua `new Date()` bị Node hiểu theo giờ HỆ ĐIỀU HÀNH - trên VPS đặt UTC thì "3h chiều" thành 22:00 giờ VN. Hermes dính đúng ca này (`jobs.py`, issue #51021), phải vá bằng cách neo timestamp naive vào timezone cấu hình thay vì timezone máy chủ. Chặn tận gốc bằng schema: quy đổi CHỈ đi qua `zonedWallClockToUtc(date, time, tz)` (luxon), không còn đường nào để cách LLM viết chuỗi làm đổi ý nghĩa giờ |
| `luxon` là dependency TRỰC TIẾP trong `package.json`, không tự cộng trừ offset tay | `cron-parser@5.6.2` (cần cho lịch `cron`) đã kéo `luxon@^3.7.2` vào cây phụ thuộc, nhưng pnpm layout chặt không cho import dependency GIÁN TIẾP (dự án từng dính đúng lỗi này khi thử import `@ai-sdk/provider` để lấy kiểu) nên phải khai thẳng mới dùng được. VN không có DST nên tự tính offset "trông có vẻ dễ", nhưng `BOT_TIMEZONE` là cấu hình - đặt `Europe/Paris` là gặp DST ngay; test hồi quy của `schedule-parser`/`next-run` chạy cả `TZ=UTC` lẫn `TZ=America/New_York` phải ra cùng kết quả |
| Job `once` trễ quá grace vẫn GỬI, kèm tiền tố "(nhắc trễ, lịch gốc HH:MM)" | Hermes vứt hẳn one-shot quá hạn (`_recoverable_oneshot_run_at` trả `None`), goclaw tắt job im lặng - cả hai làm lời nhắc biến mất không dấu vết. Với bot cá nhân, nhắc hẹn bị nuốt im lặng là kết cục tệ nhất: user đã hẹn thì phải biết nó đã xảy ra, kể cả biết muộn. Nhãn tính độ trễ từ cột `run_at` (mốc GỐC, không bao giờ bị ghi đè) chứ không phải `next_run_at` (có thể đã bị trần ngày đẩy hoặc gửi-hỏng phục hồi) - dùng nhầm cột làm nhãn trễ biến mất ở đúng job từng bị hoãn, tức đúng job cần nhãn đó nhất |
| Không retry ở tầng scheduler | `agent-loop` đã có 2 tầng chống chịu (retry glitch router khi completion rỗng, `maxRetries: 2` của SDK) - thêm tầng thứ ba ở scheduler là ba tầng chồng nhau, một job hỏng có thể nhân lên tới 6 lần gọi provider. Job lỗi thì ghi run `error`, đợi lượt sau theo lịch. Riêng lỗi ở ĐƯỜNG GỬI (mất mạng thoáng qua, khác lỗi provider) có thử lại tối đa 3 lần qua cột bền `delivery_attempts` - đây là retry cho tầng vận chuyển tin, không phải retry lượt LLM |
| 12 tool bị loại khỏi lượt theo lịch (`runsInScheduledTurn: false`), hai nhóm lý do khác nhau | Nhóm 1 - thiếu hạ tầng cho lượt cô lập: `add_reaction` (không có `msgId` thật để thả vào), `doc_file`/`nghe_noi_dung` (lượt này không có tệp nào), `verbatim_note`, `schedule_task` (luật số 1 của Hermes: job không được đẻ job), `save_memory` (không repo tham khảo nào loại tool này, nhưng đường nội dung web - job `agent` đọc web rồi tự quyết ghi gì - đi vào trí nhớ VĨNH VIỄN là prompt injection thật, và lượt theo lịch cũng không có phát ngôn nào của user để mà "học"). Nhóm 2 - phát hiện ở vòng review toàn nhánh: `send_file`, `create_word_document`, `create_excel_file`, `create_image`, `tai_video`, `tag_member` đều gọi thẳng `enqueueSend` (rate-limiter THEO THREAD của `middleware/rate-limiter.ts`) để gửi, KHÔNG đi qua `deliverProactively`/`reserveProactiveSlot` của scheduler - bộ đếm trần `SCHEDULER_MAX_PROACTIVE_PER_DAY` chỉ tăng ở đường đó nên 6 tool này né hoàn toàn trần, kể cả nhánh `[SILENT]` (không markRun). Với `LLM_MAX_STEPS` mặc định, một lượt agent theo lịch có thể gọi tới 8 lần các tool này mà không tin nào bị đếm hay giãn cách - trên tài khoản có thể bị khoá vì hành vi giống spam thì đây là đường không được phép ship. Chọn loại (an toàn, rẻ) thay vì cho đi qua đường đếm (đợi tool đó tự đi đúng đường `deliverProactively` ở đợt sau) - báo cáo dạng CHỮ (`kind='message'`/`agent` trả text) vẫn là use case chính, không bị ảnh hưởng |
| Ghi chú NGUYÊN VĂN (`verbatim_note`, bảng `verbatim_notes`) TÁCH khỏi `save_memory`; máy chủ đối chiếu nội dung với tin gốc rồi lưu ĐOẠN GỐC; system prompt chỉ có TÊN, nội dung đọc bằng tool | Đo trên model thật (gpt-combo, 2026-10-24): người dùng gửi thông báo kèm "ghi nhớ tin này, khi nào hỏi thì gửi lại" thì 4/4 lần `save_memory` TÓM TẮT hoặc chỉ lưu đoạn cuối mà vẫn báo "đã ghi nhớ" - mô tả của nó dạy "viết ngắn, 1-2 câu", trần 500 ký tự buộc tự chia phần, và trần 50 fact xóa phần đầu trước phần sau. Dặn bằng lời không đủ nên có cửa từ chối thật: `khop-nguyen-van.ts` so khớp bỏ qua khác biệt khoảng trắng (model hay nuốt dấu cách cuối dòng) và ký tự vô hình `p{Cf}` nhưng phải đúng từng ký tự còn lại, rồi lưu ĐÚNG byte người dùng đã gửi chứ không lưu chữ model chép. Model thật (gpt-6.1 qua combo) hay chép đúng cả đoạn rồi thêm RÁC ngắn ở đuôi ("server?", "།", có lần 47 ký tự vô nghĩa), thử lại thì rác đổi khác nên từng kẹt tới bộ chống lặp: bỏ rác đuôi khi phần khớp dừng ĐÚNG cuối một dòng của bản gốc, phần thừa <= 60 ký tự, và phần thừa KHÔNG có trong tin gốc (có thì là chữ thật, model bỏ sót dòng giữa); tool báo lại phần đã bỏ + phần tin gốc còn sau chỗ dừng để model tự xét. Nguồn đối chiếu = 2x `HISTORY_CONTEXT_LIMIT` dòng gần nhất của thread (tin của lượt này đã vào lịch sử lúc nhận). Sửa một chỗ đi đường thay-đoạn (`sua`: đoạn cũ phải có đúng MỘT lần trong ghi chú) vì chữ đính chính không nằm nguyên văn trong tin nào. Chạm trần số ghi chú thì TỪ CHỐI, không tự xóa cái cũ. Tên ghi chú siết charset lúc lưu (không `<`, không ký tự ẩn) vì nó nằm trong prompt mọi lượt sau; nội dung trả về bọc `wrapUntrustedContent`. Luật bất đối xứng DM/nhóm giống `memories`. Loại khỏi lượt theo lịch như `save_memory` |
| `getDailyUsage` gom theo ngày trong JS (`dayKeyOf` qua luxon) thay vì SQL `datetime(created_at, '+7 hours')` | Cộng cứng 7 tiếng trong SQL chỉ đúng với `Asia/Ho_Chi_Minh` không DST - sai ngay khi `BOT_TIMEZONE` là zone có DST, mà đây là biến cấu hình được chứ không phải hằng số. Câu SQL giữ nguyên mệnh đề `created_at >= ?` để chặn phạm vi quét, việc gom theo ngày chuyển hẳn sang JS. Chi phí chấp nhận được: đo trên DB thật chỉ 67 dòng `agent_turns` (179 `messages`) tổng cộng - cửa sổ 7 ngày luôn là vài chục dòng. Cùng gốc bệnh với 2 chỗ khác đang tính "hôm nay" theo ngày UTC (`overview-stats.ts`, frontend `overview-page.tsx`) nên sửa CẢ BA cùng lúc - hai bên trước đó cùng sai theo cùng một kiểu nên tình cờ khớp nhau, sửa lẻ một chỗ sẽ làm lộ ra chỗ kia |
| Trần tin chủ động đếm theo TIN ZALO (không phải lượt job), lưu ở bảng bền `proactive_send_counters` (không phải bộ nhớ tiến trình) | `sendReplyInParts` cắt câu trả lời dài thành tới `ZALO_MAX_MESSAGE_PARTS` (5) tin - đếm theo LƯỢT job thì "trần 10 tin/ngày" thật ra cho phép tới 50 tin Zalo thật. Và trần ngày là ràng buộc DUY NHẤT ở chiều KHỐI LƯỢNG (lưới đỡ đầu ở `SCHEDULER_MIN_INTERVAL_MINUTES` chỉ chặn TẦN SUẤT - `every 5 phút` vẫn lọt ra 288 lượt/ngày); đếm trong bộ nhớ thì restart bot là mất trần. KHÔNG đếm từ `scheduled_job_runs`: bảng đó bị `openRun` tự prune xuống `SCHEDULER_RUN_LOG_KEEP` (mặc định 50) dòng MỖI JOB - 1 job `every 5 phút` đẻ 288 dòng/ngày thì dòng buổi sáng bị xoá trong vài giờ, đếm lại tụt về 0 giữa ngày (undercounting, sai chiều nguy hiểm nhất cho một cơ chế chống spam). Giành chỗ NGUYÊN TỬ bằng SQL `INSERT ... ON CONFLICT DO UPDATE SET count = count + 1 WHERE count < ?` (đọc `changes` để biết có giành được không) - cần thiết vì bỏ khoá thread ở tầng tick (để tin thật không bị chặn theo job) làm N job cùng thread cùng đến hạn có thể cùng đọc-rồi-ghi trúng cùng một giá trị đếm cũ |
| Job bị guard chặn (account rớt phiên / thread tắt bot / trần ngày) KHÔNG tiêu suất chạy; job `once` gửi hỏng thử lại tối đa 3 lần qua cột bền `delivery_attempts` | Bản đầu gọi `markRun` cho MỌI status kể cả `skipped` - job `once` (`maxRuns` luôn = 1) chạm max ngay ở LẦN BỊ CHẶN ĐẦU TIÊN, `enabled=0` vĩnh viễn dù chưa từng gửi được gì. Account rớt phiên là ca BÌNH THƯỜNG của zca-js, không phải hiếm. Bất biến chốt: "một lời nhắc chưa từng gửi được thì không bao giờ được coi là đã chạy". Gửi hỏng (mất mạng thoáng qua) thì thử lại tối đa 3 lần trước khi tiêu suất - phân biệt "chưa gửi" (retry) với "gửi được MỘT PHẦN rồi hỏng" (không retry, coi là đã chạy - người dùng đã nhận chữ, gửi lại từ đầu là nhắn trùng) bằng cách kiểm `reply.deliveredText` khác rỗng trước khi rẽ nhánh |
| "Chạy thử ngay" trên dashboard phải GIÀNH job (`next_run_at = NULL`) trước khi dispatch, đúng bài clear-before-dispatch của vòng tick thật - CỘNG THÊM route từ chối 409 khi job còn lượt `status='running'` | Nếu job đang QUÁ HẠN lúc bấm thử (đúng use-case có giá trị nhất) và job `kind='agent'` chạy lâu hơn `SCHEDULER_TICK_MS`, một tick THẬT có thể xen vào giữa. `listDueJobs()` lọc `next_run_at IS NOT NULL` nên giành job đóng cửa sổ đụng độ với TICK TƯƠNG LAI hoàn toàn (tick sau đó không còn thấy job "due"), nhưng KHÔNG đóng được cửa sổ với lượt ĐÃ dispatch TRƯỚC lúc bấm thử - claim không huỷ hay biết gì về một lượt đang chạy dở từ trước (vòng review toàn nhánh phát hiện tài liệu từng khẳng định nhầm "đóng hoàn toàn"). Ca đó: tick thật đã dispatch, đang chạy (row `scheduled_job_runs` còn `running`), user bấm thử - snapshot/claim/restore của trial không hề hay biết, dẫn tới nhắn trùng, mất kết quả lượt thật, hoặc job chết im lặng khi 2 tab cùng bấm. Vá thêm: route `POST /:id/run` từ chối 409 NGAY khi thấy job còn dòng `status='running'`, chặn TỪ TRƯỚC lúc trial kịp snapshot - chỉ còn 1 khe TOCTOU cỡ 1 câu SQL, đủ hẹp để loại ca thật (lượt agent dài phút). Restore đặt trong `try/finally` để job không kẹt vĩnh viễn ở trạng thái đã giành nếu có lỗi bất ngờ |
| Nhánh HỎNG của tool trả object `{ok:false,loi}` (`ketQuaLoi`), nhánh thành công vẫn trả chuỗi trần | Repo đã chốt "tool không ném ra agent loop" - mọi nhánh hỏng bắt lại rồi trả câu cho model. Hệ quả không ai để ý: AI SDK CHỈ sinh phần `tool-error` khi `execute` NÉM, nên nhánh hỏng trả chuỗi đi vào `toolResults` như kết quả bình thường và `tool-loop-guard` mù với nó - hai trong ba bộ đếm của guard là code chết từ lúc viết ra (đo thật: `web_fetch` hỏng trên 8 URL khác nhau, `web_search` rỗng trên 8 từ khóa khác nhau, guard đều không chặn). Chọn OBJECT chứ không phải tiền tố chuỗi kiểu `"[LỖI] ..."` vì nội dung web và tin nhắn của người lạ đi thẳng vào chuỗi kết quả: luật nào dựa trên CHỮ cũng có thể bị soạn cho trùng, còn hình dạng object thì nội dung không tự giả được (nó luôn nằm trong TRƯỜNG, không bao giờ là cái vỏ). `laKetQuaLoi` kiểm cả `typeof loi === "string"` vì repo có sẵn 4 type khác cùng hình dạng `{ok:false,...}` nhưng khác tên trường (`reason`, `error`). Kết quả RỖNG: rỗng mà chắc chắn là thành công (`schedule_task list`), rỗng mà không phân biệt được với hỏng là hỏng (`web_search` - chuỗi provider nuốt lỗi rồi cũng trả mảng rỗng) |
| Lớp làm sạch đầu ra (`zalo/sanitize-reply-text.ts`) đặt ở tầng CALLER, không đặt trong `sendReplyInParts` | `sendReplyInParts` phục vụ cả lượt chat lẫn lượt theo lịch, mà hai đường có luật khác nhau: lượt theo lịch phải kiểm `[SILENT]` TRƯỚC khi làm sạch (làm sạch trước thì bộ lọc bỏ mất chính cái nhãn mà nhánh im lặng dựa vào, và job "không có gì mới" sẽ nhắn mỗi sáng đúng thứ nó sinh ra để tránh), còn job hỏng thì IM chứ không nhắn câu lỗi kỹ thuật. Nội dung chặn: markdown (Zalo không render nên `**đậm**` hiện nguyên ký tự), rò system prompt (chặn HẲN - gửi nửa vời thì không ai biết phần nào còn rò), nhãn `[SILENT]` lọt vào chat thường. Dấu hiệu rò prompt lấy từ hằng số dùng chung `agent/prompt-leak-markers.ts` mà `persona-prompt.ts` nội suy vào - sửa lời persona mà quên sửa bộ canh thì lớp chặn im lặng ngừng hoạt động. Kiểm rò trên chữ GỐC trước khi bỏ định dạng, để `**Quy tắc an toàn...**` không lách được. CỐ Ý bỏ qua `__đậm__`/`_nghiêng_` (gạch dưới sống đầy trong tên file và URL thật) và chỉ bỏ DÒNG KẺ của bảng markdown chứ không dựng lại bảng - dòng kẻ không mang chữ nào nên bỏ là mất trắng, còn dựng lại bảng thành văn xuôi là đoán mò |
| Ngưỡng guard bị kẹp xuống dưới `LLM_MAX_STEPS` lúc dựng, không hạ mặc định trong env | Ba số 5/8/5 bê từ `tool_guardrails.py` của Hermes nhưng bê thiếu ngữ cảnh: ở Hermes `max_iterations` mặc định là 90 nên 8 chỉ là 9% ngân sách, còn ở đây trần mặc định là 8 nên ngưỡng 8 đứng đúng bằng trần - mỗi step một lệnh gọi thì `stepCountIs` luôn dừng trước, bộ đếm không bao giờ chạm tới. Kẹp lúc dựng (`nguongTheoTranStep`) chứ không hạ mặc định để người đặt `LLM_MAX_STEPS=30` vẫn được đúng ba số của Hermes. Nói cho đúng mức lợi: với trần 8 thì kẹp chỉ đưa `chanCungToolLoi` từ 8 xuống 7, sớm hơn ĐÚNG một step - giá trị thật của guard nằm ở chỗ nó đếm được nhánh hỏng không-ném, kẹp chỉ để ngưỡng không nằm ngoài tầm với |

## Kho tri thức

RAG cấp đoạn cho tool `kb_search`: chủ bot nạp tài liệu (upload hoặc gõ tay),
gán nguồn cho từng agent, bot tra bằng từ khóa (FTS5 + bm25, hợp nhất RRF).
Toàn bộ mã nằm ở `src/knowledge/` (đọc file, cắt đoạn, tìm kiếm),
`src/server/routes/kb-routes.ts` (tạo/đọc/xóa nguồn, upload, gán agent - KHÔNG
có route sửa tên/nội dung nguồn) và
`kb-inspect-routes.ts` (2 route CHỈ ĐỌC: xem đoạn đã cắt, agent nào đang gán
một nguồn - tách riêng để `kb-routes.ts` giữ dưới 200 dòng).

### Đường đi: từ upload tới câu trả lời

```
Dashboard (upload file / gõ tay)
        |
POST /api/kb/sources/file|text   (kb-routes.ts: chặn dung lượng ở TẦNG ĐỌC,
        |                         kiểm chữ ký thật - magic bytes, lưu file
        |                         data/kb/<fileId>.<dinhDang>, ghi DB "cho_xu_ly",
        |                         TRẢ VỀ NGAY - không đợi xử lý xong)
        |
kb-ingest-worker.ts (setInterval 5s, luồng CHÍNH)
        |    giành nguồn (UPDATE nguyên tử, so_lan_thu += 1 NGAY trong câu
        |    UPDATE - không phải ở nhánh catch, vì nguồn làm worker TREO
        |    không bao giờ chạy tới được code "sau khi hỏng")
        v
new Worker(kb-extract-worker.js)   <-- THREAD RIÊNG, xem mục dưới
        |    đọc file (docx/xlsx qua SAX + trần chống zip bomb, pdf qua unpdf,
        |    txt/md đọc thẳng) -> cắt đoạn theo tiêu đề/đoạn văn/câu
        |    postMessage({ chu, doan })
        v
luuDoan()  (luồng CHÍNH - nơi DUY NHẤT được mở kết nối SQLite)
        |    1 giao dịch: xóa đoạn+FTS cũ -> chèn kb_chunks -> chèn kb_chunks_fts
        v
datTrangThai(id, "san_sang", { soDoan })   <-- câu UPDATE riêng, SAU luuDoan()
        v
kb_search tool (agent loop, có mặt trong schema chỉ khi agent đã gán nguồn)
        |    timTheoTuKhoa (bm25, lấy DƯ x3 để chừa chỗ khử trùng)
        |    -> hopNhatRrf (đồng nhất với 1 danh sách, chừa chỗ thêm vector)
        |    -> khử trùng nội dung -> đóng gói theo ngân sách ký tự
        v
wrapUntrustedContent(...)  ->  model  ->  câu trả lời có [Nguồn: ...]
```

### Lược đồ: 3 bảng thật + 1 bảng ảo FTS5

`taoBangKnowledgeBase` (`kb-schema.ts`) chạy trong `runMigrations()`, CÙNG
connection SQLite với mọi bảng khác. KHÔNG dùng `FOREIGN KEY` (`database.ts`
không bật `PRAGMA foreign_keys`) - mọi nơi xóa `kb_sources` phải tự dọn 3 bảng
kia tường minh trong một giao dịch (`kb-source-store.ts#xoaNguon`).

| Bảng | Cột đáng chú ý | Vai trò |
|---|---|---|
| `kb_sources` | `trang_thai` (`cho_xu_ly`/`dang_xu_ly`/`san_sang`/`hong`), `so_lan_thu`, `noi_dung_goc` | Một dòng = một nguồn (file hoặc gõ tay). `so_lan_thu` là bộ đếm lần THỬ GIÀNH xử lý - chặn nguồn làm worker treo/chết lặp vô hạn (xem mục worker thread) |
| `kb_chunks` | `source_id`, `thu_tu`, `tieu_de` (breadcrumb `H1 > H2 > H3`), `noi_dung`, `phang` | Một dòng = một đoạn đã cắt. `phang` là bản ĐÃ BỎ DẤU của `tenNguon + tieu_de + noi_dung` gộp lại - cột duy nhất FTS5 thật sự đọc |
| `agent_kb_sources` | `agent_id`, `source_id` (khóa chính kép) | Nguồn nào agent nào ĐƯỢC PHÉP đọc - mặc định ĐÓNG (không có dòng = không đọc được gì, không phải đọc hết) |
| `kb_chunks_fts` (ẢO, FTS5) | `phang`, `tokenize = 'unicode61'` | Bảng ảo THƯỜNG, không phải `content=''` - xóa hàng bằng `DELETE ... WHERE rowid = ?` bình thường, không cần câu `INSERT INTO fts(fts,rowid,...) VALUES('delete',...)` mà bản contentless đòi hỏi. `rowid` gán TƯỜNG MINH bằng đúng `kb_chunks.id` lúc chèn, để `bm25()` trả rowid tra ngược ra đúng đoạn |

Vì sao cột `phang` đã bỏ dấu: `remove_diacritics 2` của FTS5 không xử lý được
chữ `đ` (U+0111 là chữ cái riêng, không phải dấu phụ tổ hợp), nên tự bỏ dấu
bằng `bo-dau-tieng-viet.ts` TRƯỚC khi ghi, thay vì dựa vào tokenizer.

### Tiến trình con trích xuất - vì sao bắt buộc

**Cập nhật 2026-11-18:** trích xuất đã chuyển từ worker thread sang TIẾN TRÌNH
CON (`shared/chay-tien-trinh-con-co-tran.ts`), dùng chung với tệp người dùng
gửi. Hai PoC buộc phải đổi: PDF 128 KB có luồng Flate bom phình 385 MB
ArrayBuffer NGOÀI heap (worker `resourceLimits` không thấy, container 768 MB
chết), và V8 vượt heap trong worker có lúc `abort()` CẢ tiến trình. Con thì
SIGKILL luôn an toàn, RSS đo từ `/proc/<pid>/statm` mỗi 25 ms
(`EXTRACT_MAX_RSS_MB`), một con mỗi lúc (`shared/hang-doi-trich-xuat.ts`). Cái
giá ~50 MB RSS mỗi con (lý do bản cũ chọn worker) giờ chấp nhận được vì chỉ có
một con. Phần dưới là lý do GỐC của việc tách luồng - vẫn đúng.

Đặt timeout cho code ĐỒNG BỘ đang quay CPU trên CÙNG một luồng là **không làm
được**: `setTimeout`/`AbortSignal` chỉ được xét ở ranh giới event loop, mà một
vòng lặp/regex đồng bộ đang quay không bao giờ nhả ranh giới đó cho tới khi
xong. `worker.terminate()` là cách DUY NHẤT có thật để dừng nó giữa chừng - đo
được cắt một vòng lặp CPU đồng bộ trong **2,2 ms**. Chi phí đổi lại: boot một
worker mất **~30 ms** mỗi lần trích xuất - chấp nhận được vì đây là việc CHẠY
NỀN (không nằm trong request upload). `node:sqlite` chạy được trong worker
thread, nhưng module trích xuất (`kb-extract-worker.ts`) CỐ Ý không mở kết nối
DB ở đó - giữ bất biến "một connection dùng chung cho cả process" bằng cách
worker chỉ trích xuất + cắt đoạn, trả kết quả qua `postMessage`, luồng chính tự
ghi DB sau khi nhận. `child_process.fork` bị loại vì tốn thêm ~53,5 MB RSS mỗi
tiến trình con - đắt hơn hẳn so với một worker thread.

`trichXuatTachLuong()` (`chay-trich-xuat-tach-luong.ts`) là chỗ dựng worker:
timeout `KB_EXTRACT_TIMEOUT_MS` gọi `worker.terminate()` khi quá hạn, và lỗi
được phân biệt hai loại - `LoiTrichXuatBiNgatGiuaChung` (worker bị buộc dừng
hoặc chết bất thường, KHÔNG biết tài liệu hỏng thật hay chỉ máy chậm nên GIỮ
NGUYÊN `dang_xu_ly` chờ tick sau xét lại theo `so_lan_thu`) khác với lỗi trích
xuất THƯỜNG (file hỏng/định dạng lạ, đánh `hong` ngay). Cả đọc file LẪN cắt
đoạn (`catThanhDoan`) đều chạy trong worker; chỉ bước GHI DB (`luuDoan`) còn
lại trên luồng chính - đây là phần DUY NHẤT còn "giữ nhịp bot", và chi phí của
nó bám theo TỔNG LƯỢNG CHỮ ghi xuống `kb_chunks`/FTS, KHÔNG phải số đoạn cắt
ra - số đoạn chỉ là yếu tố phụ RẤT YẾU. Đo 3 tài liệu để tách hai biến: (A)
20MB ít tiêu đề -> 23.164 đoạn, ghi ~1,05s; (B) 20MB dày tiêu đề -> 68.986
đoạn (gấp ~3 lần đoạn của A, CÙNG byte với A) ghi ~1,2s - chỉ lệch ~15% dù số
đoạn gấp 3; (C) 6,7MB (đúng 1/3 byte của A) dựng riêng để ra ~24.228 đoạn
(khớp số đoạn của A) ghi ~0,35s - đúng ~1/3 thời gian của A, khớp tỉ lệ BYTE
chứ không khớp số đoạn (A và C gần như CÙNG số đoạn). Kết luận: đổi số đoạn
giữ nguyên byte chỉ tăng khoảng 15% thời gian; đổi byte giữ nguyên số đoạn thì
thời gian đổi tỉ lệ thuận.

### Thư mục `kb/` trên đĩa

`data/kb/<fileId>.<dinhDang>` - `fileId` là 8 byte ngẫu nhiên
(`randomBytes(8).toString("hex")`, sinh ở `kb-routes.ts:92`, TRUYỀN VÀO
`luuFile()` của `kb-file-store.ts` chứ không sinh ở đó), KHÔNG PHẢI tên file
người dùng đặt. `fileId` này CŨNG KHÔNG PHẢI `id` của dòng `kb_sources` - đó
là một `randomBytes(8)` KHÁC, sinh riêng ở `kb-source-store.ts:77`
(`taoNguon`) khi ghi dòng DB; hai id độc lập, xem comment tại chỗ sinh
`fileId` ("Id lưu file KHÔNG PHẢI id của dòng DB"). Tên gốc chỉ lưu ở cột
`kb_sources.ten` (hiển thị), không bao giờ chạm đường dẫn thật - `segmentAnToan`
(`kb-file-store.ts`) còn lọc lại phòng id lỡ mang ký tự lạ, chặn `..`/`/`/`\`
thoát khỏi thư mục. Nguồn `loai='text'` (gõ tay) không ghi file nào,
`duong_dan` để trống, nội dung nằm thẳng trong cột `noi_dung_goc`.

### Các trần đã đặt (kèm căn cứ)

Toàn bộ nằm ở `src/knowledge/ooxml-limits.ts` (đọc OOXML) và
`tuning-definitions.ts` nhóm `kb` (chỉnh được từ dashboard). Container tự host
mặc định 768 MB RAM (`docker-compose.prod.yml`) -> Node old space **SUY RA**
~384 MB (heuristic mặc định của V8 khi KHÔNG có cờ `--max-old-space-size` -
repo không đặt cờ này ở đâu cả, `grep` xác nhận 0 kết quả ngoài comment đo
đạc; V8 tự lấy `old_generation ~ physical/2` khi thiếu cờ) dùng CHUNG cho mọi
tài khoản Zalo -> một lượt xử lý OOXML chỉ nên chiếm ~200 MB đỉnh.

| Trần | Giá trị | Căn cứ |
|---|---|---|
| `TRAN_MOT_ENTRY` | 32 MB | Nửa `TRAN_TONG_GIAI_NEN` - `document.xml` lớn nhất đo được trên file Word thật là 7,13 MB (headroom 4,5x) |
| `TRAN_TONG_GIAI_NEN` | 64 MB | Trần TỔNG cho cả archive (cộng dồn mọi entry đọc trong một phiên) - bắt được ca chia nhỏ archive (vd `sharedStrings.xml` + nhiều `sheetN.xml`, mỗi cái dưới trần entry mà tổng vẫn vượt) |
| `TI_LE_NEN_TOI_DA` | 500:1 | Trần lý thuyết DEFLATE là 1032:1; OOXML thật đo cao nhất 50,2x. 500 nằm giữa 293 (file máy sinh thoái hóa) và 1028 - không dùng 100:1 kiểu Apache POI vì tiền lệ false-positive hàng loạt trên Excel hợp lệ |
| `TRAN_SO_ENTRY` | 256 entry | Corpus OOXML thật đo trung bình 23,2 entry, cao nhất 99 (headroom 2,6x) - một .docx nhiều ảnh vẫn hợp lệ, chữ thông báo KHÔNG dùng từ "zip bomb" cho ca này |
| `TRAN_DO_SAU_XML` | 256 cấp lồng | Chặn ReDoS/tràn stack của chính bộ đọc SAX - Word thật hiếm khi lồng quá ~20 cấp |
| `TRAN_TONG_KY_TU_TRICH` | 8 MB chữ | Chặn "XML hợp lệ nhưng toàn chữ" - chữ thật thường chỉ chiếm 1-2% cỡ XML nên các trần zip/depth ở trên không bắt được dạng bom này |
| `TRAN_SO_COT_EXCEL` | 16.384 (cột XFD) | Cột cuối cùng THẬT của Excel - chặn `r="AAAAAAA1"` (7 chữ cái) quy ra chỉ số cột hơn 321 triệu, từng gây OOM FATAL của V8 (không bắt được bằng try/catch, nặng hơn cả ReDoS vì giết hẳn process) |
| `TRAN_TONG_SO_O` | 2.000.000 ô | Chặn CÔNG CẤP PHÁT do ô đệm (cột nhảy cóc), không phải chữ trích ra - một hàng toàn ô rỗng từng khiến vòng lặp lấp cột chạy ~1,6 tỉ lần `push`, khóa event loop 21,7 giây trên input chỉ 507 KB |
| `KB_MAX_FILE_MB` | 1-100 MB (chỉnh được) | Chặn ở TẦNG ĐỌC (`hono/body-limit`), không đợi gom hết byte vào RAM |
| `KB_EXTRACT_TIMEOUT_MS` | 5s-600s (chỉnh được) | Trần cho worker thread - quá hạn bị `terminate()`, không kẹt cả bot |
| `KB_MAX_INGEST_ATTEMPTS` | 1-5 lần (chỉnh được) | Nguồn làm worker treo/chết lặp lại quá số lần này bị đánh `hong` hẳn, không thử lại vô hạn qua các lần khởi động lại |

**Ràng buộc chéo** (`runtime-tuning-settings.ts`, nhóm `LUAT_CHEO`): `KB_MAX_RESULT_CHARS`
phải đủ chỗ cho `KB_TOP_K x (KB_CHUNK_CHARS x (1 + KB_CHUNK_OVERLAP_PERCENT/100) + phần vỏ)`
- thiếu ràng buộc này thì `KB_TOP_K=5` và `=20` có thể cho ra kết quả GIỐNG HỆT
NHAU (các đoạn cuối bị vứt lặng lẽ vì trần kết quả quá nhỏ so với cả hai cấu
hình). Đây là loại ràng buộc GIỮA nhiều tham số mà nhìn từng ô nhập rời nhau
trên dashboard sẽ không ai nhận ra - luật chỉ áp khi người dùng đang đổi MỘT
trong các tham số liên quan, để một cấu hình sẵn có lệch (đặt tay trong `.env`)
không khóa cứng cả trang Cấu hình.

## Tệp người dùng gửi (đọc tệp đính kèm + OCR)

Plan: `plans/261117-1525-doc-file-dinh-kem-tu-chat/` (research + số đo ở `reports/`).

### Đường đi

```
Zalo share.file -> parser giữ href/tên (đã làm sạch)/đuôi/cỡ khai
  -> ghi lịch sử: dòng tin + [tệp đính kèm "tên"] ; bảng tep_dinh_kem: href + metadata
  -> tin GỌI bot: tải + đọc sẵn chạy nền (napSan) ; tin nhóm thụ động: chỉ ghi
tool doc_file(tepSo, trang?, tuKyTu?)
  -> layNoiDungTep: cache chữ còn hạn? dùng : tải lại (allowlist CDN Zalo, https, từng hop)
     -> tiến trình con: nhận diện bằng byte -> pdf/docx/doc/xlsx/chữ
     -> trang PDF ít chữ -> tiến trình con render JPEG ~2000 px (cụm tối đa 8 trang)
        -> MODEL CHÍNH chép nguyên văn, song song theo đường ống, thử lại từng trang lỗi tạm
  -> kết quả: phần đầu do máy chủ dựng + khối nonce chứa mọi chuỗi người lạ
```

### Ba lớp tuổi thọ

| Lớp | Sống bao lâu |
|---|---|
| Thẻ tên tệp trong lịch sử | như lịch sử |
| Dòng `tep_dinh_kem` + `href` | `ATTACHMENT_RETENTION_DAYS` (7) từ lúc gửi - khớp tuổi link Zalo đo được (dưới 7 ngày tải lại 835/835) |
| Chữ đã trích / OCR | hạn TRƯỢT `ATTACHMENT_CACHE_IDLE_HOURS` (24) từ lần đọc cuối, không vượt dòng trên |
| Byte gốc | chỉ trong RAM |

Tool result không sống qua lượt (lịch sử chỉ giữ chữ cuối của assistant), nên
cache chữ là bắt buộc: không có nó thì mỗi câu hỏi tiếp lại tải + OCR lại.

### Quyết định và lý do

- **Không gửi PDF thẳng cho model**: 9Router v0.5.116 biến part `file` thành
  chữ JSON trên đường model `cx/*` (`openai-responses.js`).
- **OCR = render trang + model đọc ảnh**, không tesseract.js. Trang < 30 ký tự đi
  thẳng OCR, KHÔNG xét "trang có vẽ ảnh": pdf.js âm thầm bỏ ảnh vượt `maxImageSize`
  trước khi phát lệnh vẽ (trang quét 600 dpi hiện như trang trắng), và dựng danh
  sách lệnh vẽ là giải mã mọi ảnh (300 trang: 49 giây). Trang trắng thật thì model
  trả "[trang trống]". Render trong tiến trình con riêng (canvas không chạy trong
  worker thread).
- **Ảnh quá cỡ (> 16 MP, scan từ ~410 dpi) thu nhỏ TRƯỚC khi pdf.js vẽ**
  (`attachments/thu-nho-anh-qua-co-trong-pdf.ts`): pdf.js giải mã ảnh bằng JS ở cỡ gốc
  rồi chép thêm canvas RGBA cỡ gốc - đo trên image prod, một trang 600 dpi màu/xám/1 bit
  lên 524/530/425 MB, vượt trần RSS 320 MB. Bước dò rẻ trên byte thô (`/Width x /Height`)
  quyết định có mở `pdf-lib` không; có thì chép trang sang PDF một trang, thay ảnh quá
  cỡ bằng JPEG cạnh dài 2048 rồi để pdf.js vẽ bản đó (pdf.js vẫn lo xoay/ma trận/chữ
  vector). Giải mã: JPEG qua Skia hai bước (lấy mẫu 1/2 không làm mượt, gỡ `src` ngay -
  Skia giữ bản giải mã tới lúc đó, GC không thu), Flate 8 bit giải nén THEO LUỒNG cộng
  dồn từng hàng, ảnh 1 bit (CCITT/JBIG2/Flate) để pdf.js `getOperatorList` giải mã ra
  1 bit đóng gói (4 MB/trang 600 dpi) rồi tự thu nhỏ. Sau sửa: 248/167/149 MB; tệp 40 MB
  tám trang màu 600 dpi 285 MB; 300 dpi không đổi (305 MB / 43 MB). Tiến trình con chạy
  `--expose-gc` để thu bản chép IPC trước khi cấp RAM cho ảnh. Ngoài phạm vi: ảnh
  JPEG2000/bảng màu/CMYK thô/có `/Decode` quá cỡ, ảnh trong luồng nội dung (inline) -
  vẫn đi pdf.js như cũ.
- **`.doc` qua `word-extractor` CHỈ sau bộ kiểm CFB** (`attachments/kiem-cau-truc-cfb.ts`):
  thư viện tin mọi con số trong tệp.
- **Đọc tệp xong thì tạm tắt tool ghi bền / tác động ngoài tới hết lượt**
  (`agent/chan-tool-sau-khi-doc-tep.ts`): gỡ khỏi `activeTools` + `execute` tự từ
  chối. Giữ `web_search`/`web_fetch`, tool tạo/gửi tệp.
- **Suất tính theo người HỎI**, hoàn suất khi không đọc được gì.

### Rủi ro còn lại (chấp nhận)

- `web_fetch` tới URL do tệp xúi có thể làm kênh rò dữ liệu - cùng mức nội dung web.
- Đổi `activeTools` giữa lượt đổi phần schema tool đầu prompt: các step sau
  `doc_file` mất prompt cache của lượt đó.
- Nội dung tệp mà model CHÉP vào câu trả lời hay tham số tool khác vẫn vào trace.
- Trang quét có kèm dòng chữ thật >= 30 ký tự (dấu Bates) bị coi là trang chữ.

## Nghe lời thoại (tin thoại, ghi âm, video)

Plan: `plans/261212-1433-nghe-loi-thoai-ghi-am-video/`. Code: `src/nghe/`, tool
`nghe_noi_dung` (`agent/tools/nghe-noi-dung-tool.ts`).

### Đường đi

```
Zalo chat.voice / chat.video.msg / share.file (.m4a .mp3 .mp4...)
  -> parser: IncomingFile có `loai` (thoai | video | tep-nghe) ; bảng tep_dinh_kem cột `loai`
  -> lịch sử: [tin nhắn thoại] / [video gửi kèm, dài m:ss] / [tệp đính kèm "tên"]
  -> KHÔNG nạp sẵn (napSan chỉ cho tài liệu)
Lượt agent (message-turn-processor, cả tin chen):
  tin thoại -> layLoiThoaiTep -> tải CDN Zalo (<= 10 MB) -> cắt -> router
            -> dòng tin + dòng lịch sử: [tin nhắn thoại 0:12, máy chép lời] <lời>
tool nghe_noi_dung(url? | mucSo, tuKyTu)
  mục trong chat: layLoiThoaiTep (video/tệp tải trong HÀNG ĐỢI TẢI VIDEO)
  link: whitelist -> suất -> metadata (chặn quá trần phút) -> byte -> cắt -> router
  -> phần đầu do máy chủ dựng + bản chép trong khối nonce
Cắt (thuần JS, không giải mã): ADTS | MP3 | MP4/M4A/3GP (stbl + moof) -> đoạn <= 110 s
Router: POST <base>/audio/transcriptions, model cx/transcribe, 2 suất cả máy, mỗi việc 1 suất
```

### Quyết định và lý do

- **Cắt bằng JS ở ranh giới khung nén, không ffmpeg trong image bot.** Router chỉ
  nhận <= 120 giây và <= 25 MiB mỗi lần (đo trên 9Router 0.5.131: 400 "Audio duration
  exceeds 120 seconds"); image bot cố ý không có ffmpeg. AAC/MP3 khung độc lập nên cắt
  ở ranh giới khung là tệp hợp lệ; MP4 thì rút mẫu AAC rồi gắn header ADTS 7 byte.
  Chỗ cắt chọn ở quãng khung nhỏ nhất trong 30 giây cuối đoạn (khung nhỏ = gần im
  lặng) để đỡ xẻ đôi một từ. Đo trên kho thật: 706/706 tin thoại, 206/206 m4a,
  389/389 video có tiếng đọc được; mọi loại đoạn ra được ffmpeg CỦA ROUTER giải mã sạch.
- **Router chỉ nhận tên `provider/model`** (combo trả 400 "Invalid model format"), và quyền
  của khóa xét đúng model thật - combo trong danh sách cho phép KHÔNG cấp quyền cho model
  bên trong ở đường này (đọc `src/sse/handlers/stt.js` + `keyAccess.js` của 9Router, đo 403).
  Cấu hình ở modal Settings của tool (`runtime-transcribe-settings.ts`): mặc định dùng chung
  base URL + khóa của LLM chính, bỏ tích thì nhập router + khóa riêng - nhập riêng thiếu key
  thì CHƯA chạy chứ không lấy lẫn khóa LLM. Model mặc định env `TRANSCRIBE_MODEL`. Nút thử gửi
  0,5 giây im lặng (`nghe/thu-chep-loi.ts`) - ca 2026-12-13 khóa chat bị giới hạn model nên mọi
  lần chép lời 403 mà chỉ người dùng thật mới thấy.
- **Tin thoại = lời người gửi nói**: vào dòng tin như chữ gõ, không bọc nonce, ghi vào
  `messages.content` (khác tài liệu - chữ trích tài liệu không vào `messages`). Bản chép
  video/ghi âm/link qua tool là nội dung NGOÀI: bọc nonce, không vào log/trace
  (`tool-ket-qua-nhay-cam.ts`).
- **Nghe mục trong chat bật cờ tạm tắt tool ghi bền** như `doc_file`, trừ tin thoại
  của CHÍNH người hỏi. Link thì không (cùng nếp `web_fetch`).
- **Tách danh sách**: `doc_file` chỉ thấy dòng `loai IS NULL`, `nghe_noi_dung` chỉ thấy
  dòng có `loai` - chung danh sách "10 tệp gần nhất" thì một tràng tin thoại đẩy mất PDF.
- **Giữ suất router theo ĐOẠN, không theo tệp**: router có 2 suất trên cả máy (503
  "Transcription capacity reached"); tệp 45 phút giữ trọn một suất là tin thoại của
  người khác chờ cả phút. 503/429 chờ rồi thử lại tối đa 6 lần; 5xx thử thêm 1 lần.
- **Video nặng tải trong hàng đợi tải video, chỉ tới khi CẮT xong**: chung trần dung
  lượng + song song với `tai_video` nên phép tính RAM `kiemRamVideo` (ngân sách theo trần container, xem `ramDuocDungMb`) vẫn đúng; đoạn ra là
  bản chép riêng phần tiếng nên buffer gốc thả được trước khi chép (vài phút).
- **Link Facebook/Instagram lấy LUỒNG TIẾNG** (`CHON_FORMAT_AM_THANH`, m4a) - nhẹ hơn
  video 10-20 lần. **TikTok thì KHÔNG**: format `audio` của TikTok trong yt-dlp là
  `music.playUrl` - nhạc nền (tra `extractor/tiktok.py`). Bộ chọn loại `format_id=audio`
  VÀ đường link chỉ dùng luồng tiếng cho FB/IG.
- **Trần**: `TRANSCRIBE_MAX_MINUTES_PER_FILE` (45, user chốt) chặn trước khi gọi router
  (thời lượng biết ngay sau bước cắt; với link biết từ metadata, trước khi tải);
  `TRANSCRIBE_MAX_MINUTES_PER_HOUR` theo người gửi, đếm PHÚT (bộ đếm theo giờ có trọng
  số), hoàn phần đoạn hỏng. Luật chéo: trần giờ >= trần tệp.
- **Công tắc**: tắt tool `nghe_noi_dung` (agent hoặc account) là tắt luôn việc tự nghe
  tin thoại - thẻ trong tin nói rõ "tính năng đang tắt" để bot trả lời thật.

- **RAM có biên dù tệp ác ý** (vòng rà soát đo được bản đầu: MP4 dựng 1,91 MB -> RSS
  946 MB, qua một tin thoại tự chép): khung trong typed array (`DayKhung`), bảng MP4 đọc
  thẳng từ buffer, trần thời lượng + trần số khung (130/giây) chặn ngay lúc tách, quãng
  rác > 64 KB thì dừng dò. Sau sửa: cùng tệp 88 -> 88 MB, 6 ms. Không dùng tiến trình con
  (IPC nhân đôi buffer video, mà đã có biên).
- **Tin thoại**: trần riêng 330 giây (Zalo cho thu 5 phút), hàng tải riêng (3 cả máy, 1
  mỗi người), ngân sách thời gian chung cho cả batch (`TRANSCRIBE_VOICE_TURN_TIMEOUT_SECONDS`)
  - bước chép chạy TRƯỚC lượt agent, ngoài trần thời gian lượt, mà vẫn giữ khóa thread.
  Tool chuyển `abortSignal` của lượt xuống tới bộ tải + router; hủy thì hoàn suất.
- **Kiểm rẻ trước khi tải**: có router chưa (tool còn `available()` - gọi thẳng hãng
  thì tool ẩn), còn suất phút chưa. Định dạng lạ KHÔNG ghi lỗi vĩnh viễn (trang lỗi CDN
  > 2 KB cũng ra "lạ"). Bản thiếu đoạn giữ 10 phút trong RAM cho đọc tiếp `tuKyTu`.

### Rủi ro còn lại (chấp nhận)

- Endpoint chép lời là API nội bộ của ChatGPT qua tài khoản Codex của router - có thể
  đổi/khóa; trần phút mỗi giờ là lớp giữ tài khoản.
- Edit list (`elst`) bị bỏ qua: thời lượng có thể dư vài giây so với trình phát (3/400).
- WAV/OGG/WebM/FLAC không cắt được: gửi nguyên, dài quá 2 phút thì báo không hỗ trợ.
- Tin thoại trong nhóm không gọi bot thì không chép (không có lượt); hỏi sau thì tool chép.
- Nội dung video do link xúi (prompt injection) nằm trong nonce, tool ghi bền vẫn bật
  ở chế độ link - cùng mức rủi ro `web_fetch`.

## Tin trả lời (trích dẫn) và trang Sessions kiểu Zalo

Người dùng bấm "Trả lời" một tin (kể cả tin từ nhiều ngày trước) thì zca-js gửi kèm khối `quote`
(`TQuote`: `ownerId`, `globalMsgId`, `msg`, `attach`, `fromD`, `ts`, `cliMsgType`). Trước đây parser
bỏ qua nên model chỉ thấy câu cụt và đoán theo chuyện đang bàn gần nhất (đo model thật: 0/6 đúng).

### Đường đi

1. `zalo-reply-quote-in.ts` đọc khối `quote` -> `ParsedMessage.trichDan`. Tin gốc không phải chữ
   (`msg` trống) mang nhãn theo `cliMsgType` đo trên kho thật: 32 ảnh, 44 video, 46 tệp, 38 link,
   31 thoại, 36 sticker. Chỉ tin link mới lấy URL - ảnh/tệp cũng có `href` nhưng đó là link CDN.
2. Lúc ghi tin (`record-incoming-message.ts`): tra tin gốc trong lịch sử bằng `msg_id`
   (`globalMsgId` khớp mã tin gốc ở 2888/2890 trích dẫn đo trên kho). Thấy thì người viết, tên, giờ,
   nội dung, `messages.id` lấy từ DÒNG LỊCH SỬ. Lưu cột riêng `messages.trich_dan` (JSON).
3. Dựng dòng cho model: `ganTheTraLoi` (MỘT hàm cho lượt hiện tại, tin chen, lịch sử, bản tóm tắt)
   đặt thẻ `[trả lời tin của "Tên" lúc dd/mm hh:mm: "đoạn trích"]` lên đầu nội dung tin.
4. Tool `doc_file` / `nghe_noi_dung`: số thứ tự **0** (hoặc bỏ trống) = mục của tin được
   trả lời, tra thẳng theo dòng tin gốc; `verbatim_note` có `tin_duoc_tra_loi` lưu nguyên văn cả tin đó.
   PHẢI có giá trị tường minh: model điền ĐỦ mọi trường của tool (production 6/6 lời gọi, số luôn là 1,
   cả `url: ""`), nên bản đầu chỉ có "bỏ trống = tin được trả lời" không bao giờ chạy ngoài đời. Eval
   `tra-loi-tep-*` / `tra-loi-video-*`: trước 2/3 (model tự đếm từ lịch sử; tệp ngoài danh sách đánh số
   thì thử số 1 rồi 10 rồi bảo gửi lại tệp), sau 9/9 với số 0; các ca chép lời không trả lời vẫn chọn 1.
   Ảnh của tin được trả lời thì không qua tool: tự gắn ngay trước dòng tin trong lượt.
5. Phát lại 37.002 tin thật 30 ngày của kho cục bộ qua đúng đường nhận tin (DB tạm): 0 lỗi; 2.505/2.505
   tin trả lời thành thẻ cho model; tin gốc có trong lịch sử mà tra không ra: 0; tool chọn đúng mục ở
   35/35 tin trả lời tệp và 51/51 tin trả lời video/thoại. Link ảnh CDN Zalo tải được (không cookie,
   không referer) khoảng 14 ngày, sau đó 404 - trang Sessions hiện ô "Ảnh đã hết hạn".

### Quyết định và lý do

- **Mọi trường của `quote` do client người trả lời tự khai** (zca-js `sendMessage.ts`: `qmsgOwner`,
  `qmsgId`, `qmsg`, `qmsgTs` lấy từ caller). Nên tin gốc có trong lịch sử thì tin dòng lịch sử, và
  `ts` khai phải nằm trong [2001, lúc nhận + 5 phút] - số vượt giới hạn `Date` làm `toISOString()`
  NÉM, đủ để một tin của người lạ làm hỏng mọi lượt của nhóm đó.
- **Tên và đoạn trích là chữ người khác**: gom một dòng, lọc ký tự ẩn, `"`->`'`, `[`/`]`->`(`/`)`,
  tên đặt trong nháy kép, đoạn trích cắt 300 ký tự. Nhãn `(chưa xác minh)` đứng TRƯỚC tên - đặt sau
  thì một tên hiển thị soạn khéo đẩy nhãn ra khỏi phần model đọc là người viết.
- **Nhãn chưa xác minh tính lúc dựng dòng theo allowlist HIỆN TẠI**, không chốt lúc ghi - cùng cách
  nhãn của dòng tin; người viết không rõ hoặc tin gốc là thông báo Zalo thì luôn mang nhãn.
- **Cột riêng, không nhét vào `content`**: cùng lý do `dinh_dang` (khớp nguyên văn, tìm kiếm).

### Trang Sessions

- Dữ liệu hiển thị (ảnh kèm cỡ + album, tệp, video, thoại, link, danh thiếp) dựng lúc nhận tin
  (`hien-thi-tin-den.ts`) vào cột `messages.hien_thi` - `rawData` của Zalo không được lưu nên không
  dựng lại được về sau. Model KHÔNG đọc cột này. Không lưu thêm byte nào ra đĩa.
- Link ảnh chỉ giữ khi trỏ CDN Zalo (`zalo-cdn-hosts.ts`, dùng chung với bộ tải tệp): mở dashboard
  không được tải ảnh từ máy chủ do người gửi chọn (lộ IP, giờ xem). Ảnh nạp `no-referrer`; link hết
  hạn hiện "Ảnh đã hết hạn".
- Chữ có định dạng và danh sách dùng bộ dựng chuyển từ repo kho lưu trữ tin Zalo của chủ bot (MIT),
  chỉ nhận đúng mã kiểu Zalo, màu đúng 6 số hex.

### Rủi ro còn lại (chấp nhận)

- Trích dẫn tin của bot: tin bot không lưu `msg_id` nên không đối chiếu được với lịch sử - chữ là lời
  khai của người trả lời (nằm trong chính dòng của họ, người lạ thì dòng đã mang nhãn).
- Tool chọn mục của tin được trả lời tra THẲNG theo dòng tin (`layTepCuaTin`, `docTinTheoId`); mục đã
  hết hạn lưu thì báo hết hạn. Chỉ áp cho tin trả lời trong batch mở lượt - tin trả lời gửi CHEN giữa
  lượt thì tool vẫn mặc định mục mới nhất.
- Ảnh xem trước của thẻ link / avatar danh thiếp do client người gửi chọn, chỉ giới hạn ở host CDN
  Zalo. Nếu một host CDN Zalo là proxy tải ảnh gốc khi chưa có trong cache thì một URL riêng có thể báo
  cho người gửi LÚC dashboard được mở (không lộ IP người vận hành) - chưa đo.
- Tin bot trả lời trong nhóm có trích dẫn tin người dùng trên Zalo nhưng trang Sessions chưa vẽ ô đó
  (nhánh gửi lại không kèm trích dẫn khi Zalo từ chối - lưu thì có thể vẽ một trích dẫn không tới).
- Sticker và cảm xúc (reaction) chưa ghi vào lịch sử - bot không thấy chúng.

## MCP client

Bot là MCP **client** - nối RA các server MCP ngoài (chỉ HTTP/Streamable HTTP,
KHÔNG stdio - VPS hạn chế chạy lệnh tùy ý) để agent dùng tool của chúng. Sơ đồ
đầy đủ: `docs/mcp-client-architecture.html`. Spec khóa quyết định + chữ ký hàm:
`plans/260829-0726-mcp-client-cam-mcp-ngoai/reports/thiet-ke-va-interface.md`.

### Đường đi: từ dashboard tới model

```
Dashboard tab MCP --CRUD--> mcp_servers + agent_mcp_servers  (2 bảng riêng, không FK -
                                |                              dọn tay trong 1 giao dịch)
                    src/mcp/mcp-manager.ts   (nối/health/cache, 1 client sống mỗi server)
                                |
              mỗi tool khám phá được -> taoToolDefinitionMcp() -> ToolDefinition có canh
                                |
              src/agent/tools/mcp-tool-provider.ts   (provider THUẦN, không chạm DB -
                                |                      tránh vòng import + mở SQLite sớm)
              tool-registry.ts: listAvailableTools GỘP [...TOOL_DEFINITIONS, ...tool ngoài]
                                |                      (KHÔNG đường tắt - thừa hưởng MỌI bộ lọc)
                    agent-loop.ts   (model tự gọi tool ngoài y như 15 tool nội bộ)
```

### Bảo mật (2 cửa default-deny + không tin nội dung trả về)

1. **Default-deny per-agent, 2 cửa.** Cửa 1 `available()` lúc dựng schema tool
   (agent chưa được gán server -> tool không lọt vào lượt); cửa 2 recheck
   NGAY TRONG `execute` (fail-closed, phòng bị gỡ quyền giữa lượt agent đang
   chạy dở). Bảng `agent_mcp_servers` mirror `agent_kb_sources` của Kho tri thức.
2. **Kết quả không tin cậy.** Output của tool ngoài luôn qua
   `wrapUntrustedContent(text, "MCP <serverTen>/<toolTen>")` trước khi vào
   context model - cùng hàng rào với nội dung web `web_fetch`. Nhánh hỏng trả
   `ketQuaLoi(...)` (object `{ok:false}`), KHÔNG BAO GIỜ ném ra ngoài `execute`.
3. **Mọi tool ngoài mặc định `group:"action"` + `runsInScheduledTurn:false`** -
   kể cả khi server tự khai tool là `readOnlyHint` (annotation của giao thức
   MCP): annotation do BÊN NGOÀI khai không đáng tin để quyết định bảo mật.
4. **Fingerprint drift.** `fingerprintTools`/`detectToolDrift` (hàm sẵn có của
   Vercel AI SDK) băm mô tả + input schema của bộ tool lúc người vận hành duyệt,
   so lại mỗi lần nối lại - server đổi tool ngầm ("rug pull": đổi mô tả/schema
   một tool đã duyệt mà giữ nguyên tên) thì server rơi về `can_duyet_lai`,
   KHÔNG nạp tool cho tới khi người vận hành bấm "Duyệt lại" trên dashboard.
5. **Header xác thực mã hóa AES-256-GCM** như mọi secret khác trong repo (key
   LLM, Brave API key); API dashboard chỉ trả cờ `hasHeaders`, không bao giờ
   trả giá trị thật - đường xóa header tách riêng ("ô trống = giữ key cũ").

### Trạng thái 1 server (`mcp_servers.trang_thai`)

| Trạng thái | Nghĩa |
|---|---|
| `cho_ket_noi` | Mới tạo, chưa từng nối lần nào |
| `da_ket_noi` | Đang nối tốt, tool đã nạp vào cache RAM của manager |
| `loi` | Lần nối gần nhất hỏng (cột `loi` chứa thông điệp) - vòng health định kỳ (`MCP_HEALTH_INTERVAL_MS`) tự thử lại |
| `can_duyet_lai` | Bộ tool đổi so với mốc đã duyệt (drift) - KHÔNG tự nối lại, tool CŨ vẫn không được nạp cho tới khi người vận hành duyệt |

### Rủi ro còn lại chưa xử (residual risk V1)

- **Schema tool ngoài KHÔNG bị bọc.** `description` + `inputSchema` của mỗi
  tool khám phá được đi thẳng vào schema gửi model (bản chất cơ chế tool -
  không có chỗ nào để bọc như `wrapUntrustedContent` bọc KẾT QUẢ chạy tool).
  Giảm thiểu bằng operator-trust (chỉ người vận hành tự thêm server) + drift
  check (bắt server đổi mô tả/schema SAU khi đã duyệt), không loại được rủi ro
  hoàn toàn.
- **Lần nối ĐẦU TIÊN không có cổng người-duyệt.** Server mới thêm, gọi
  `ketNoiLaiServer` lần đầu -> chưa có mốc fingerprint -> nạp tool NGAY, không
  chờ ai xác nhận bộ tool khám phá được là đúng ý muốn. Drift check chỉ bắt
  được THAY ĐỔI so với mốc đã duyệt, không bắt được nội dung độc hại ngay từ
  lần khám phá đầu.

### Vì sao KHÔNG đi đường tắt

Tool ngoài không có pipeline riêng - nó CHẢY QUA đúng `listAvailableTools` như
15 tool nội bộ khác, nên tự động thừa hưởng mọi hàng rào sẵn có: tắt theo
agent/account, loại khỏi lượt chạy theo lịch hẹn, giới hạn theo loại kênh (bot
chính thức). Đổi lại, `tool-registry.ts` **KHÔNG được import thẳng**
`mcp-manager.ts` (chỉ qua provider thuần `mcp-tool-provider.ts`) - import thẳng
sẽ kéo `database.ts` mở SQLite ở module scope, vỡ đúng bẫy test đã ghi ở mục
"Bẫy khi viết test" trong `CLAUDE.md`.

## Repo tham khảo

Clone shallow (chỉ đọc, không build, không sửa) tại `D:\source-code\zalo-agent-references\` - đặt ngoài project để không dính vào git/pnpm/tsc:

| Repo | Dùng để tra |
|---|---|
| [zca-js](https://github.com/RFS-ADRENO/zca-js) | Source lib chính: `src/apis/` (chữ ký hàm thật), `examples/login.ts`, `examples/echobot.ts` |
| [zalo-agent-cli](https://github.com/PhucMPham/zalo-agent-cli) | Pattern QR login, lưu credential mã hóa. **Không harvest phần bank transfer/VietQR** |
| [zalo-personal](https://github.com/caochitam/zalo-personal) | Catalog 141 action - cách gọi zca-js cho từng tính năng |
| [deplao-builder](https://github.com/babyvibe/deplao-builder) | Pattern quản lý nhiều instance zca-js cùng lúc |
| [goclaw](https://github.com/nextlevelbuilder/goclaw) | Pattern tool hệ thống: datetime tool (weekday server tính), chuỗi web search Brave -> DDG, UI Built-in Tools. **License CC BY-NC 4.0 - chỉ soi pattern, KHÔNG copy code** |
| [hermes-agent](https://github.com/NousResearch/hermes-agent) | Agent hot nhất 2026 (Nous Research, MIT): toolset theo kênh, webhook-safe toolset (chống prompt injection), cascade provider web search trả phí -> free |

Bản `zca-js` trong `references/` chỉ là sách tra cứu - runtime dùng bản cài trong `node_modules` qua pnpm.

## Kênh thứ hai: tài khoản Bot chính thức

`src/zalo-bot/`. Kênh song song với tài khoản cá nhân, dùng **Zalo Bot API**
(`bot-api.zaloplatforms.com`). Đổi lại năng lực hẹp hơn, kênh này KHÔNG có rủi
ro bị khóa tài khoản.

**Đây là sản phẩm KHÁC với Zalo OA API** (`openapi.zalo.me`) - hai thứ bị nhầm
lẫn khắp nơi, kể cả trong tài liệu bên thứ ba. Chính sách "7 ngày kể từ tương
tác cuối" và biểu phí gửi tin là của OA API, KHÔNG áp cho đường này.

Tạo bot: mở Zalo, tìm OA "Zalo Bot Manager", chọn "Tạo bot" (mở mini app Zalo
Bot Creator). Tên bắt buộc bắt đầu bằng "Bot". Token gửi vào tin nhắn Zalo.

### Hình dạng API (đo thật, không suy từ tài liệu)

Sao chép Telegram Bot API: `POST /bot{token}/{method}`, thân JSON, phong bì
`{ok, result}`. Token nằm trong ĐƯỜNG DẪN, nên mọi chỗ log lỗi phải log tên
method chứ tuyệt đối không log URL.

| Điều | Đo được |
|---|---|
| Lỗi nằm ở trường | `description`, KHÔNG phải `message`/`error`, và luôn kèm **HTTP 200** |
| Poll rỗng | `{"ok":false,"description":"Request timeout","error_code":408}` - kết cục BÌNH THƯỜNG |
| Poll dồn dập | nginx chặn **429**, trả **HTML** không phải JSON |
| `getUpdates` | trả MỘT update mỗi lần, KHÔNG có tham số `offset` |
| Mất tin? | KHÔNG - gửi nhanh 3 tin nhận đủ cả 3, hàng chờ có đệm |
| `date` | MILI giây (Telegram dùng giây) |
| Trần tin | 2000 ký tự, server ép thật |
| Nhịp gửi | 10 tin trong 416ms, không bị chặn |
| `sendPhoto` | CHỈ nhận URL công khai - multipart, data URI, base64 đều bị từ chối |

`sendPhoto` còn kén host: `picsum.photos` và `placehold.co` chạy, còn
`upload.wikimedia.org` trả "The photo URL is invalid" dù vẫn là HTTPS mở được
bằng trình duyệt - Zalo tự đi tải ảnh từ phía server.

### 8 trong 15 tool không chạy được

Dò 17 method trên API sống: 13 cái trả `{"ok":false,"description":"Not
Found","error_code":404}`. Không có `sendDocument`/`sendFile`/`sendVideo`/
`sendAudio`, cũng không có `editMessageText`/`deleteMessage`/
`setMessageReaction`/`forwardMessage`/`getChat`/`getChatMember`.

Bị chặn (8): `send_file`, `create_word_document`, `create_excel_file`,
`create_image`, `tai_video`, `add_reaction`, `tag_member`, `get_group_info`.

Chạy được (6): `get_datetime`, `web_search`, `web_fetch`, `kb_search`,
`save_memory`, `schedule_task`. Ảnh người dùng gửi qua bot đọc thẳng bằng model chính (không còn tool `read_image`).

`schedule_task` TỪNG nằm trong danh sách chặn và là mục DUY NHẤT ở đó không
dẫn được một số đo 404 nào. Lý do thật: `run-scheduled-job.ts` lấy
`getRunningAccountApi` rồi tự dựng `duongGuiZcaJs`, tức khóa cứng scheduler vào
kênh cá nhân - tài khoản bot không bao giờ có target, job `once` bị
`concludeBlockedNotRun` phục hồi `next_run_at` rồi dispatch lại MỖI TICK, mãi
mãi, kèm lý do sai sự thật ("Account hiện không chạy" trong khi account ĐANG
chạy). Ba lớp chặn khi đó là cách chữa TRIỆU CHỨNG. Đã chữa gốc ở V3.19:
`scheduled-job-reply-target.ts` dựng đường gửi theo KÊNH.

Ảnh kênh bot CHƯA ĐO đường tải: prod chưa nhận ảnh bot nào nên chưa biết URL ảnh của Bot API nằm ở host nào,
có cần auth hay hết hạn không - vì vậy ảnh bot (`tuMayChuZalo`) không bó host CDN, chỉ chặn IP nội bộ.

Danh sách chặn nằm ở `nang-luc-kenh-bot.ts` và được `kiemTraKhaDung()` áp cho
CẢ bộ lọc schema lẫn `GET /api/tools` - một nguồn duy nhất, vì hai nơi tự tính
riêng thì lệch nhau nghĩa là dashboard báo "dùng được" trong khi model không hề
nhận được tool.

`GET /api/tools` phải nhận `?accountId=` mới biết loại kênh. Bản đầu đóng cứng
`loai: "ca_nhan"` nên nhánh bot là code chết trên đường này: chọn một tài khoản
bot ở trang Tools vẫn thấy đủ 15 tool và "Gửi file" vẫn xanh - đúng cái hậu quả
đoạn trên nói nó ngăn được.

Điểm đáng ghi: **bảng chặn giờ TRÙNG KHÍT tập tool dùng `ctx.api`** - đúng 8
tool, không dư không thiếu (`tai_video` thêm vào V3.21 giữ nguyên bất biến này). Trước V3.19 bảng có 8 mục và chính mục thừa
(`schedule_task`, không hề dùng `ctx.api`) là dấu hiệu cho thấy nó bị chặn vì
lý do khác hẳn phần còn lại. Hệ quả vẫn giữ nguyên: trên kênh bot không tool
nào cần `api` của zca-js, nên `ToolContext.api` để `null` được mà không phải
dựng stub ném lỗi.

Ẩn tool là CHƯA ĐỦ - model sẽ nói "tôi không làm được" mà không nói vì sao, và
người nhắn tưởng agent hỏng. `LUAT_PERSONA_KENH_BOT` chỉ ghép khi
`account.loai === "bot"`, nói rõ đây là giới hạn nền tảng và mời sang kênh cá nhân.

### Trừu tượng hóa kênh

`KenhLuot` (`src/zalo/kenh-luot.ts`) mô tả NĂNG LỰC của một kênh trong phạm vi
một lượt. Kênh nào thiếu năng lực nào thì để `undefined` và `processBatch` bỏ
qua - KHÔNG dựng stub ném lỗi, vì mấy việc đó đều là việc phụ.

| Năng lực | Cá nhân | Bot |
|---|---|---|
| `duongGui` (gửi chữ) | có | có |
| `batDangNhap` | có | có (`sendChatAction`) |
| `baoDaXem` | có | KHÔNG có method |
| `tuThaCamXuc` | có | `setMessageReaction` trả 404 |
| `api` (cho tool) | có | `null` |
| `tranKyTuMotTin` | theo `ZALO_MAX_MESSAGE_CHARS` | 2000 (server ép cứng) |
| `mangDinhDang` | có (thiếu = có) | `false` - Bot API không hiểu `styles` |

`mangDinhDang` không phải cờ trang trí. `soByteTin` (`split-styled-message.ts`)
cộng cả `JSON.stringify({styles})` vào ngân sách byte, mà `kenhBot.duongGui`
thì VỨT `styles`. Giữ chúng cho kênh bot là tính tiền cho thứ không bao giờ đi
trên dây, và chẻ thừa tin. Chữ vẫn đi qua `dinhDangNeuBat` để BÓC dấu markdown
(`**Bảng giá**` -> `Bảng giá`); chỉ phần `Style[]` bị bỏ, ở ĐÚNG MỘT chỗ
(`sendReplyInParts`) chứ không ở từng caller.

Kênh đi tới đường gửi qua `replyTargetTuKenh()`
(`src/zalo/reply-target-tu-kenh.ts`) - MỘT chỗ duy nhất biết trường nào của
kênh phải chở theo. Bốn caller cần nó (lượt tin nhắn cá nhân, câu trấn an kênh
bot, đường gửi scheduler, thông báo chạm trần ngày), và mọi trường mang theo
đều TÙY CHỌN, nên tự dựng bằng tay là quên một cái thì trình biên dịch im lặng
còn hậu quả thì câm.

**KHÔNG có `getRunningAccountApi`** (đã xóa ở V3.19). Hàm đó trả `api` zca-js
theo `accountId` và mọi caller của nó đều đi tiếp một bước giống hệt nhau: tự
dựng `duongGuiZcaJs`. Nó là cái bẫy có hình dạng tiện lợi - dùng đúng như tên
gọi gợi ý là khóa cứng caller vào kênh cá nhân. Cần `api` cho tool thì lấy qua
`getRunningAccountKenh(id)?.api`, đường đó bắt người đọc thấy ngay rằng `null`
là một khả năng thật.

Hai nhà máy: `kenhCaNhan(api)` (`src/zalo/kenh-ca-nhan.ts`) và `kenhBot(client)`
(`src/zalo-bot/kenh-bot.ts`). Đường đi của kênh bot:
`bot-account-runner.ts` -> `batDauVongPoll` -> `bot-message-router.ts` ->
`enqueueMessage` -> `processBatch(config, kenhBot(...), batch)`.

`bot-message-router.ts` là bản RIÊNG chứ không dùng chung
`incoming-message-router.ts`: router kia gọi ba thứ Bot API không có (biên nhận
"đã nhận", thả cảm xúc, `getGroupInfo` tra tên nhóm). Phần dùng chung thì dùng
chung thật: `shouldRespond`, `ghiTinDenVaoHistory`, `enqueueMessage`,
`processBatch`, `maybeNotifyBusyWait`, `reportPayloadAnomalies`.

**Kênh bot gửi CHỮ TRƠN** (`parse_mode: null`). Không phải vì sợ lỗi - đo được
cả `markdown` lẫn `null` đều được API chấp nhận với chuỗi có `_`/`[` lẻ - mà vì
chữ tới `duongGui` đã hết markdown rồi (`markdownSangStyleZalo` bóc dấu ra
thành `Style[]` ở tầng trên), nên xin server dựng chỉ có thể BỚT ký tự.

`ZALO_BOT_POLL_TIMEOUT_SECONDS` truyền vào vòng poll dạng HÀM, đọc lại mỗi vòng
- sửa trên trang Cấu hình ăn ngay, không phải restart account.

### Tạo tài khoản bot

Trang Accounts, bốn quyết định đáng ghi:

- **`loai` chốt LÚC TẠO**, không đổi được sau đó. Đổi loại của một tài khoản
  đang chạy là đổi luôn ý nghĩa của credential đã lưu (cookie zca-js so với
  token bot). Chặn ba lớp: `patchSchema` không khai `loai`, `updateAccount` thu
  hẹp kiểu tham số, câu UPDATE không có cột đó.
- **KIỂM token trước khi LƯU** (`PUT /api/accounts/:id/bot-token` gọi `getMe`).
  Lưu một token sai là dựng sẵn một tài khoản trông như đã cấu hình xong mà
  không bao giờ chạy - triệu chứng duy nhất là bot im lặng.
- **Lưu xong khởi động lại ngay.** Account mới có `enabled = 1` sẵn nhưng chưa
  chạy, mà nút gạt đã ở trạng thái BẬT - không tự khởi động thì người dùng phải
  bấm tắt rồi bật lại, không ai đoán ra. Với account đang chạy thì vòng poll giữ
  client cũ (token đóng gói lúc tạo client), nên đổi token vì lộ token cũ mà
  không restart là vô nghĩa.
- **Tài khoản bot mặc định ĐÓNG allowlist** (`mode: "list"`), khác tài khoản cá
  nhân. Bán kính khác hẳn: nick cá nhân phải là bạn bè mới nhắn được, còn bot
  thì ai có link cũng nhắn được - mở sẵn là mời người lạ đốt token và thử
  prompt injection.

Token nằm trong ĐƯỜNG DẪN (`/bot{token}/{method}`), nên `goi()` che token trong
mọi chuỗi sắp vào thông điệp lỗi. Không thừa: đã dựng lại được đường token đi từ
trang lỗi của cổng trung gian (echo đường dẫn) vào `warning` của PATCH account
(lên màn hình dashboard) và vào `data/logs/bot.*.log`.

### Nhóm

`getMe` trả `can_join_groups: true` (số đo thật), nhưng tài liệu Zalo ghi tính
năng nhóm "đang trong giai đoạn thử nghiệm nội bộ".

**Lấy từ TÀI LIỆU, chưa đo:** trong nhóm, bot chỉ nhận sự kiện khi bị @mention
hoặc khi ai đó reply tin của chính nó. `doiUpdateSangParsedMessage` đặt cứng
`mentionsMe: true` dựa trên khẳng định đó. Nếu tài liệu sai thì bot trả lời MỌI
tin trong nhóm - phải đo lại trước khi mở nhóm cho tài khoản thật.

## Lấy bù tin lỡ (`src/zalo/offline-replay/`)

Ca thật 2026-11-19: account cá nhân nằm im khoảng 30 giờ sau một lần DNS VPS chết, mọi tin
gửi tới trong khoảng đó không bao giờ tới bot. Zalo giữ một HÀNG CHỜ tin cho mỗi tài khoản
(khoảng 2 tuần) và gửi lại khi client xin bằng cmd 510 (1-1) / 511 (nhóm), như Zalo Web và
`zalo-archive-mcp` làm mỗi lần kết nối. Chỉ kênh cá nhân (kênh bot không có websocket).

Luồng:
1. `zalo-listener.ts` gọi hook `khiKetNoi` trong `onConnected` -> `xin-bu-tin-lo.ts` gửi
   `{version:1, cmd:510|511, subCmd:1, data:{first, lastId, preIds:[]}}` qua `listener.sendWs`
   (511 sau 510 thêm 2-5 giây). `first:true` xin TỪ mốc (`offline_replay_cursors`, chưa có
   thì từ đầu hàng chờ); còn `more` thì xin tiếp `{first:false, lastId: lastActionId}` sau 2-4
   giây. Trần 30 trang, chạm trần thì chạy tiếp từ mốc sau 60 giây trong cùng kết nối (chỉ khi
   mốc đã tiến). Trang không về 8 giây thì dừng dở; trang ĐẦU xin TỪ mốc mà không về thì bỏ
   mốc (`xoaMocLayBu` có điều kiện: chỉ xóa nếu DB vẫn giữ đúng mốc đã xin).
2. Phản hồi đọc từ khung WS thô (`raw-ws-frame-listener.ts` + `giai-ma-khung-ws.ts` +
   `doc-trang-lay-bu.ts`), không từ `old_messages`: zca-js vứt `more`/`lastActionId`.
   Trang thiếu mảng tin hoặc có `error_code` khác 0 là KHÔNG hợp lệ (dừng dở, giữ mốc) - không
   được hiểu là "hết trang".
3. Từng tin -> `tiep-nhan-tin-lay-bu.ts`: lệnh thu hồi (`content.deleteMsg`) gỡ tin gốc khỏi
   hàng chờ; tin của chính tài khoản chỉ ghi nhận giờ; tin quá trần tuổi (theo `ts` THÔ) bỏ hẳn;
   còn lại đánh dấu `layBu` rồi đi `nhanVaGhiTinDen` (chung với router: khử trùng theo
   `messages.msg_id`, bộ lọc, ghi lịch sử; KHÔNG gửi biên nhận "đã nhận" cho tin lấy bù).
4. Hết lượt -> `HangChoTraLoiTre` nhả từng hội thoại vào `enqueueMessage` (bộ gộp lo khoá
   thread, tin chen, trần batch), giãn ngẫu nhiên trong [min, max]. Mỗi người chỉ đẩy
   `TRAN_TIN_DON` tin mới nhất. Bỏ thread có tin của tài khoản SAU tin chờ cuối.
5. `loi-nhac-tra-loi-tre.ts`: batch có tin `layBu` trễ >= ngưỡng thì `buildCurrentTurnContent`
   thêm lời nhắc mở đầu câu trả lời CHỐT bằng một câu vui báo trả lời muộn (dùng chung cho tin chen).
   Lời nhắc nói THẬT với model: hệ thống gián đoạn nên không nhận được tin, không phải nó quên;
   giọng vui nhưng câu đùa lấy HỆ THỐNG làm chủ ngữ ("hệ thống bên mình vừa ngủ một giấc dài"),
   bị hỏi lý do thì giải thích nhẹ nhàng. Đo trên model thật: câu đùa "mình vừa ngủ một giấc" thì
   lượt sau (thấy nhãn gián đoạn) model gọi chính nó là "lời giải thích bịa" và xin lỗi vì thiếu
   trung thực, 3/3 lượt.
6. Tin lấy bù trễ từ ngưỡng xin lỗi được chốt `denTre` MỘT lần lúc nhận (`tiep-nhan-tin-lay-bu.ts`;
   chớp mạng vài phút thì không), ghi cột `messages.den_tre = 1`. Tách khỏi `layBu` vì `layBu` bị gỡ
   khi người đó nhắn lại (không xin lỗi) trong khi dòng lịch sử đã ghi - đọc hai trường là lệch. Dòng lịch
   sử, dòng của lượt hiện tại và dòng tóm tắt hội thoại mang nhãn `NHAN_DEN_TRE` do HỆ THỐNG dựng
   trong header (`user-message-line.ts`), nên các lượt SAU cũng biết - lời nhắc ở bước 5 chỉ có ở
   lượt trả lời trễ. Ca thật 2026-11-20: thiếu nhãn này, bị hỏi "tại sao bạn phạm lỗi" ở lượt
   sau thì model tự nhận "mình không đặt lịch nhắc". Prompt tóm tắt dùng bản ngôi thứ ba
   (`NHAN_DEN_TRE_TOM_TAT`). Tin nhận trước khi có cột thì không có nhãn.
7. Lượt SAU (bị hỏi/trách chuyện trả lời trễ): KHÔNG xin lỗi, không tự trách - lỗi hệ thống, bot không
   làm sai gì (người dùng chốt). Cần HAI chỗ, đã đo trên model thật: luật trong `BASE_PERSONA` (trích
   đúng `NHAN_DEN_TRE`) + `loiNhacSauGianDoan` ở cuối lượt khi cửa sổ lịch sử còn tin mang nhãn. Chỉ lời
   nhắc cuối lượt: 12/12 lượt vẫn xin lỗi vì câu đùa. Chỉ persona: hết chữ "xin lỗi" nhưng vẫn tự chê
   giọng đùa, không hỏi tiếp việc cần làm. Cả hai: 5/5 sạch, bình thản, có gợi ý giúp tiếp.

Tin trực tiếp: `daCoTinDen` chặn trùng (cmd 501 + 551, trực tiếp + trang lấy bù); tin không
trùng không self đẩy mốc khi hàng chờ Zalo đã bắt kịp. Người có tin lỡ đang chờ nhắn tin mới mà bot
sắp trả lời (`daTraLoiTrucTiep`, theo (thread, người gửi)): họ biết bot chạy lại rồi, nên tin lỡ CŨ
hơn tin đó CỦA HỌ bị bỏ hẳn (kể cả trang về muộn) - không trả lời riêng, không xin lỗi; tin cũ vẫn
trong lịch sử làm ngữ cảnh. Tin lỡ MỚI hơn (lần mất mạng sau) xử lý như thường. Tin trực tiếp bị lọc
không tính. Tin cũ đã nhả vào bộ gộp mà lượt chưa chạy thì chỉ gỡ cờ trễ (trả lời chung, không xin lỗi).

Giới hạn đã biết (chấp nhận):
- Hàng chờ trả lời trễ chỉ trong RAM: restart giữa lúc nhả thì thread còn chờ không được trả
  lời - `dungVaBaoBoDo` log WARN tên từng thread.
- Phiên đăng nhập MỚI bằng QR không được Zalo gửi bù (đo ở archive: 0 tin).
- Tin self có thể là của chính bot; chủ nhắn tay TRONG lúc đang nhả không thấy (`selfListen:false`).
- Tin lấy bù trong trần tuổi được ghi với `id` mới hơn tin trực tiếp đã có (lịch sử đọc theo `id`).
- Nhịp giãn tính theo hội thoại; nhóm có N người gửi ra N lượt liền, có thể N câu xin lỗi.
- Bật lại `LAY_BU_ENABLED` có hiệu lực từ lần kết nối sau. Trang lỗi hình làm handler riêng của
  zca-js ném -> log ERROR "Listener báo lỗi" (nhiễu, đã tự xử lý).

## Ràng buộc từ Zalo (qua zca-js)

- 1 listener/account: mở Zalo Web trên trình duyệt sẽ đá listener bot (bot tự reconnect với backoff).
- Rủi ro khóa nick vì dùng unofficial API - chỉ dùng nick phụ, giữ rate limit gửi tin.
- zca-js v2 bỏ sharp: gửi ảnh cần `imageMetadataGetter` - đã wire bằng package `image-size` trong `zalo-client.ts`.

# Research: bot đọc file người dùng gửi trong chat (pdf / docx / doc / xlsx + OCR PDF quét)

Ngày: 2026-11-17. Bản 2 (thay bản đầu cùng ngày).

Nguồn:
- DB prod `/data/zalo-agent.db` (read-only, 8.203 tin từ 2026-08-07) + log `/data/logs`.
- Repo tham khảo đã `git pull` lên mới nhất ngày 2026-11-17: 9router (v0.5.116 = đúng bản prod), hermes-agent, goclaw, deepseek-harness, zca-js, deplao-builder. Clone mới openclaw (main, shallow).
- Repo `zalo-archive-mcp` của user: code + quét cấu trúc dữ liệu thật (826 tin `share.file`, chỉ đếm field, không in nội dung).
- 3 PoC chạy cục bộ trên file độc tự dựng (script ở scratchpad, không đụng project).

Tên người dùng đã ẩn danh.

## 1. Nhu cầu thật trên prod

| Đuôi | Số tin | Việc người dùng xin |
|---|---|---|
| pdf | 6 | tách trang 3 sao kê ngân hàng; tìm tài liệu theo công văn; tóm tắt bài giảng 51 trang; dịch giấy tờ nhập học tiếng Hàn (PDF QUÉT); kịch bản báo cáo trong nhóm |
| doc (97-2003) | 4 (2 file x 2 lần) | soạn bản kiểm điểm theo mẫu + khung tiêu chí |
| docx | 2 | sửa biên bản công nợ rồi gửi lại bản Word; kế hoạch BHYT |
| xlsx | 1 ca, nhiều file | tổng số cây của mỗi sheet trong từng file |
| png/mp4 gửi DẠNG FILE | 3 / 5 | gửi dạng file cho khỏi bể ảnh, bot cũng không thấy |

- 19 câu trả lời của bot thừa nhận "chỉ thấy tên file". Người dùng tự xoay xở bằng dán chữ hoặc chụp từng trang.
- Kho `zalo-archive-mcp` (dùng Zalo rộng hơn) có thêm tín hiệu: pdf 122, docx 74, zip 66, xlsx 50, html 37, txt 34, pptx 11.
- Nhịp hội thoại sau khi gửi file: câu hỏi tiếp theo về file dồn trong 1-2 giờ đầu; quá vài giờ thường đã sang chủ đề khác. Khoảng cách giữa 2 tin người dùng cùng thread: p50 1,1 phút, p90 12 giờ, p99 7 ngày.

## 2. Payload Zalo và link tải (đã đo bằng dữ liệu thật)

- Parser hiện tại (`src/zalo/zalo-message-parser.ts:76-89`) chỉ lấy `title`, bỏ `href` + `params`.
- `content` của `share.file`: `title, description, href, thumb, childnumber(=0), action(""), params(chuỗi JSON), type("")`. `params` luôn có `checksum, fileExt, fType`; thường có `fileSize` (chuỗi ở 795 tin, SỐ ở 31 tin - phải nhận cả hai), `fdata`, `checksumSha`.
- Host `href`: `file-stal-N.dlfl.vn` (725), `fgN.dlfl.vn` (80), `doN.dlfl.vn`, `otN.dlfl.vn`, `fN-zfcloud.zdn.vn`. Không có query string, path không mang đuôi file.
- **Tải không cần cookie**: archive tải 990 file bằng GET trơn (chỉ UA + Referer `chat.zalo.me`). OpenClaw/goclaw cũng GET trơn.
- **Tuổi thọ link**: dưới 7 ngày tải thẳng được 835/835; 7-14 ngày 140/142; 14-30 ngày chỉ 20 tải thẳng được; trên 30 ngày không cái nào. Cũ nhất từng tải thẳng được: 21,4 ngày. Gia hạn link cần API `renewlink` không chính thức (zca-js không có) - KHÔNG cần cho tính năng này.
- MIME do CDN trả về không tin được (121 file là `application/octet-stream`) -> nhận diện bằng BYTE.
- `href`, `fileSize`, `fileExt` do CLIENT người gửi tự khai (zca-js `sendMessage.ts:494-511`) -> coi như dữ liệu kẻ tấn công kiểm soát.
- Mỗi file là một tin riêng (`childnumber` luôn 0). Nhóm và 1-1 cùng hình dạng.

## 3. Các harness giữ nội dung file thế nào

| | Chữ của file vào context bằng đường nào | Sống bao lâu | Phiên tự hết hạn khi ngồi im? |
|---|---|---|---|
| OpenClaw | gắn THẲNG vào tin người dùng (`<file>` bọc nonce), lưu luôn vào transcript | phát lại MỌI lượt tới khi compaction; pruning chỉ cắt tool result, không cắt tin người dùng; file trên đĩa giữ vô hạn nếu không đặt `attachments.ttlHours` | Không (mặc định `none`) |
| Hermes | chỉ file chữ nhỏ (<= 100 KB) gắn thẳng; PDF/Office: ghi chú đường dẫn, model tự gọi `read_file` | file cache xóa sau **24 giờ** (hằng số); tool result lưu vào transcript, quá đuôi bảo vệ thì bị thay bằng "[Old tool output cleared]" | Không - đã GỠ luật reset theo idle/hằng ngày khỏi core |
| goclaw | chỉ một THẺ `<media:document>` + tool `read_document` | thẻ (MediaRef) sống trong lịch sử, compaction CHUYỂN tối đa 30 thẻ sang đoạn giữ lại; kết quả `read_document` không bao giờ bị hard-clear; không dọn file theo thời gian | Không (chỉ `/reset`) |
| deepseek-harness | tool `read` có phân trang | tool result lưu tới khi áp lực context; compaction giữ ĐƯỜNG DẪN, không giữ nội dung - cần thì đọc lại | - |

Điểm chung, áp dụng được cho mình:
1. **Không ai dùng "ngồi im lâu thì kết thúc task"**. Hermes từng có rồi gỡ. Lý do: người dùng quay lại "file hôm qua" mà bot đã quên là trải nghiệm tệ nhất. Độ "liên quan" tự rơi theo cửa sổ lịch sử + tóm tắt, không theo đồng hồ.
2. **Thẻ tham chiếu BỀN, nội dung LƯỜI**: thứ nằm lâu trong lịch sử là một dòng nhỏ trỏ tới file; nội dung đọc lại khi cần (goclaw, deepseek, Hermes).
3. **File nhị phân không nhét thẳng vào prompt** (trừ OpenClaw, và đó là cái đắt nhất: tài liệu 50K ký tự đi theo mọi lượt).
4. Bài học ghi trong code của họ:
   - Hermes `run.py:2503`: ghi chú phải bảo model "tự trích", ghi "hỏi người dùng" là model đùn việc.
   - Hermes `read_extract.py:243`: PDF quét một phần từng biến thành "mất dữ liệu câm"; cảnh báo phải nằm ĐẦU kết quả vì phân trang có thể không bao giờ đọc tới cuối.
   - OpenClaw: tin nhóm không gọi bot thì KHÔNG tải file đính kèm.
   - OpenClaw: đánh dấu "[Partial document: X of Y pages]" khi cắt.

**Khác biệt riêng của bot mình**: tool result KHÔNG được lưu qua lượt (`history-to-model-messages.ts:100-101` chỉ giữ chữ cuối của assistant). Nên mỗi lượt hỏi tiếp về file, model phải gọi tool lại. Hệ quả: **phải cache CHỮ đã trích** (và nhất là chữ OCR - OCR tốn tiền vision theo từng trang), nếu không mỗi câu hỏi tiếp lại tải + trích + OCR lại từ đầu.

## 4. Đề xuất: giữ nội dung file bao lâu

Ba lớp, mỗi lớp một tuổi thọ:

| Lớp | Chứa gì | Tuổi thọ đề xuất | Lý do |
|---|---|---|---|
| Thẻ trong lịch sử | dòng `[tệp #id: "ten.pdf", 12 trang]` trong tin người dùng | như lịch sử (`HISTORY_MAX_MESSAGES_PER_THREAD`) | rẻ, giúp model biết đã có file; tự trôi khỏi cửa sổ 25 tin như mọi tin khác |
| Metadata + `href` | bảng riêng, khóa theo tin | 7 ngày (= `MEDIA_RETENTION_DAYS` mặc định, khớp tuổi link Zalo đo được) | còn `href` thì tải lại được khi cache chữ đã hết |
| Chữ đã trích / OCR | bảng cache riêng | **trượt**: hết hạn sau X giờ KHÔNG ai đọc, trần cứng 7 ngày | đúng trực giác "còn chat thì còn dùng": mỗi lần đọc là gia hạn; ngưng lâu thì tự rơi. Rơi rồi mà link còn sống thì tool tải + trích lại trong suốt |
| Byte gốc | chỉ trong RAM | xong việc là bỏ | giống quyết định video; sao kê/hộ chiếu không nằm trên đĩa |

Quá 7 ngày (hoặc link chết): tool trả `ketQuaLoi` bảo model nhờ người dùng gửi lại file.

X mặc định cần chốt. Đề xuất 24 giờ - khớp Hermes và khuyến nghị bảo mật (dữ liệu tài chính là dữ liệu nhạy cảm theo Luật BVDLCN 91/2025 + Nghị định 356/2025). Chỉnh được trên trang Cấu hình.

Xóa account/thread thì xóa luôn hai bảng này (cùng lớp mồ côi/hồi sinh như `friend_requests`, `agent_kb_sources`).

## 5. Thiết kế tool đề xuất (`doc_file`)

- **Nhận tin**: chỉ `msgType === "share.file"` (KHÔNG gộp `share.link`, cũng có `href`). Ảnh gửi dạng file (đuôi ảnh + byte là ảnh) -> đi đường ảnh có sẵn.
- **Lịch sử**: tên file của người lạ phải lọc (`locKyTuAn`, bỏ `[]<>`, xuống dòng, trần 100 ký tự, giữ đuôi) và đặt TRONG ngoặc JSON trong chính dòng tin của người dùng - không dựng nhãn `[gửi file: ...]` kiểu bot tự viết (cùng bài học giả nhãn `tacGia` của video).
- **Tải sớm cho tin GỌI bot**: tin 1-1 hoặc có @mention thì bắt đầu tải + trích (+ OCR) ngay lúc nhận, chạy nền, để lời gọi tool đầu tiên nhanh. Tin nhóm nghe thụ động: không tải, chỉ ghi thẻ; nếu sau đó có người hỏi tới thì tool tải lười (link còn sống nhiều ngày).
- **Tool**: `doc_file({ tepSo?, tuKyTu? })`: `tepSo` = 1 là file mới nhất trong thread (cùng kiểu `read_image`). Trả về:
  - Đầu kết quả: tên, định dạng, số trang, "đã OCR N/M trang", "[Một phần tài liệu: ...]" nếu cắt.
  - Chữ bọc `wrapUntrustedContent` với nonce mới mỗi lần, trần ký tự mỗi lần đọc, `tuKyTu` để đọc tiếp.
  - Excel: TSV theo sheet + số liệu MÁY CHỦ tự tính (số dòng, tổng từng cột số mỗi sheet). Đúng ca "tổng số cây mỗi sheet", model khỏi cộng nhẩm. Chỉ là phép tính trên dữ liệu, không chạy code model sinh.
- **Mọi nhánh hỏng bọc `ketQuaLoi`** theo luật repo. Câu lỗi tách: link hết hạn (nhờ gửi lại), file quá lớn (kèm con số), định dạng chưa hỗ trợ, file có mật khẩu, file hỏng.
- **Prompt**: một dòng trong persona dặn "có thẻ tệp thì tự gọi `doc_file`, đừng bảo người dùng gửi lại" (bài học Hermes).

## 6. Định dạng

| Định dạng | Cách làm |
|---|---|
| pdf có lớp chữ | unpdf (nâng lên 2.x, xem mục 7), đọc từng trang, dừng ở trần ký tự |
| pdf quét / trộn | OCR (mục 7), quyết định THEO TỪNG TRANG |
| docx | `extract-docx-text.ts` có sẵn; bỏ chữ ẩn `<w:vanish/>` |
| xlsx | `extract-xlsx-text.ts` có sẵn + số liệu tự tính; bỏ sheet `veryHidden`, gắn nhãn sheet `hidden` |
| doc | `word-extractor` 1.0.4 SAU bộ kiểm cấu trúc CFB tự viết (mục 8) |
| ảnh gửi dạng file | đường vision có sẵn |
| txt/csv/md | gần như miễn phí (decode UTF-8 + trần) |
| xls, pptx, zip, html | chưa làm. xls: SheetJS trên npm dính CVE, bản vá chỉ trên CDN của họ. pptx 11 ca trong kho archive, 0 ca trên bot |

## 7. OCR PDF quét (làm ngay đợt này)

Gửi PDF thẳng cho model: **loại hẳn**. 9Router v0.5.116 (đúng bản prod) `openai-responses.js:380-382` biến part `file` thành chữ JSON trên đường model `cx/*`.

Hướng chọn: **dựng từng trang thành ảnh JPEG rồi đưa vision sidecar sẵn có chép chữ**. Cùng cách OpenClaw làm (96 DPI, ngân sách 4 MP điểm ảnh); goclaw và Hermes cũng đẩy PDF quét sang vision.

- **Nâng `unpdf` 1.9.1 -> 2.x là BẮT BUỘC**:
  - pdf.js trong bản 1.9.1 không giải mã được ảnh CCITT G4 / JBIG2 / JPEG2000. Tôi tự kiểm trong bundle: decoder cần module WASM mà bản đóng gói không nạp, lời gọi sẽ ném "failed to initialize". Đây đúng là chuẩn nén của scan đen trắng (văn bản nhà nước), tức trang ra TRẮNG. Release note unpdf v2.0.1 ghi đã sửa.
  - Bản 2.x có `inspectPages` (độ dài chữ, chữ ẩn, độ phủ ảnh theo trang) để quyết định trang nào cần OCR.
  - Cái giá: chỉ ESM, đòi Node >= 24 (Docker `node:24-alpine`, máy dev v24.11.1 - ổn; `engines` trong `package.json` phải đổi `>=22.13` -> `>=24`). Bản 2.0.0 ra 2026-10-28, 2.2.1 ra 2026-11-15.
- **Thêm `@napi-rs/canvas` 1.1.1**: binary dựng sẵn cho `linux-x64-musl`, không có script cài (không cần `allowBuilds`), image nặng thêm khoảng 32 MB.
- **Chạy trong TIẾN TRÌNH CON (`fork`), KHÔNG trong worker thread**: maintainer canvas khuyên rõ đừng dùng trong worker (issue #377, #988). Crash native trong worker là chết cả bot. Tiến trình con thì `kill` an toàn.
- **Chữ Hàn trong PDF có lớp chữ**: cần CMap (cài `pdfjs-dist` để unpdf 2.x tự nối, hoặc chép riêng thư mục `cmaps/`). Không có thì PDF tiếng Hàn dạng chữ có thể trích ra rỗng rồi bị nhầm là bản quét.
- **Thông số**:
  - Cạnh dài khoảng 1800-2000 px (scale ~2), JPEG chất lượng 0,85 (0,2-0,5 MB/trang).
  - Khoảng 2.400 token/trang với GPT ở detail high.
  - Mặc định 5 trang OCR, chỉnh được tới khoảng 10, nói rõ "đã OCR N/M trang".
  - Mỗi lúc một trang, `page.cleanup()` sau mỗi trang, `maxImageSize` khoảng 16 MP.
  - Timeout khoảng 15 giây CPU mỗi trang render.
- **Vision sidecar**: thêm prompt CHÉP CHỮ riêng cho OCR, trần output khoảng 4-8K token/trang. `DESCRIBE_MAX_TOKENS = 2048` hiện tại sẽ cắt cụt sao kê dày. Kết quả OCR cache theo mục 4.
- **Không dùng tesseract.js**: tải traineddata từ CDN lúc chạy (đụng rootfs chỉ đọc), có postinstall, tốn RAM, yếu với bảng và tiếng Hàn/Việt.
- **pdf.js an toàn với CVE đã biết**: CVE-2024-4367 sửa từ 4.2.67, CVE-2026-16633 sửa từ 6.2.108. Cả 6.4.299 lẫn 6.5.438 đều đã vá.

## 8. Bảo mật - phát hiện qua PoC (quan trọng nhất)

Ba PoC trên file độc tự dựng, cả ba đều ra **cạn bộ nhớ chết cả tiến trình**:

1. **PDF bom Flate (ẢNH HƯỞNG CẢ CODE ĐANG CHẠY)**:
   - Tôi tự chạy lại: PDF **128 KB** -> đỉnh **385 MB** bộ nhớ buffer, trình đọc vẫn trả "ok". Bản 255 KB của agent lên 769 MB buffer / 872 MB tiến trình, vượt trần container 768 MB.
   - Cầu dao RAM của worker không chặn được vì đây là bộ nhớ NGOÀI heap - đúng như chú thích `chay-trich-xuat-tach-luong.ts:64-68` đã cảnh báo, nay có PoC.
   - Đường **Kho tri thức hiện tại** đang dính. Rủi ro hôm nay thấp vì chỉ người vận hành upload, nhưng thành nghiêm trọng ngay khi file của người lạ đi qua cùng đường.
2. **`word-extractor` (.doc)**:
   - Lấy cỡ sector thẳng từ header file. File 1 KB với shift 27 làm worker vượt heap -> **V8 abort cả tiến trình** (exit 134), giống giới hạn đã ghi ở CLAUDE.md.
   - Shift 28 cấp 256 MB ngoài heap mà không ai bắt.
   - Chuỗi sector vòng A->B->A lặp vô hạn.
3. **`cfb`** (thư viện thay thế): chuỗi dùng chung đuôi làm phình bậc hai - file 1 MB ra 506 MB.

Việc PHẢI làm:
- **Mọi trích xuất file chat (và OCR) chạy trong tiến trình con**:
  - `--max-old-space-size` nhỏ.
  - Tiến trình cha canh RSS của con và SIGKILL khi vượt ngưỡng; timeout tổng.
  - Đọc PDF từng trang, dừng ở trần ký tự (thay `extractText(mergePages)`), trần số trang.
  - Đo lại bằng chính các PoC trên làm test hồi quy.
- **`.doc`: bộ kiểm CFB tự viết chạy TRƯỚC `word-extractor`**:
  - magic `D0CF11E0A1B11AE1`, chỉ v3/shift 9 hoặc v4/shift 12;
  - mọi liên kết sector nằm trong file;
  - KHÔNG sector nào bị trỏ tới hai lần;
  - duyệt chuỗi bằng bitmap đã-thăm;
  - bắt buộc có stream `WordDocument`;
  - gặp `EncryptedPackage` thì báo "file có mật khẩu".
- **Tải file**:
  - chỉ https; allowlist host kiểm ở TỪNG hop chuyển hướng: `zdn.vn, zadn.vn, dlfl.vn` (+ `flchat.vn, dlmd.me` theo OpenClaw và archive), khớp `host === d || host.endsWith("." + d)`;
  - hạn chót tổng khoảng 60 giây;
  - trần byte đếm trên byte THẬT đọc được (không tin `fileSize`): đề xuất pdf 20 MB, office 10 MB.
  - Hiện `downloadFromPublicUrl` cho redirect sang mọi host public và nhận cả http.
- **Nhận diện bằng byte**:
  - `%PDF`, zip có `word/document.xml` mới là docx, có `xl/workbook.xml` mới là xlsx;
  - CFB magic cho doc;
  - ảnh qua bộ đọc byte ảnh có sẵn.
- **Đồng thời 1 việc trích xuất trên cả tiến trình** (dùng chung với Kho tri thức) + trần mỗi người gửi mỗi giờ.
- **Log/trace**:
  - Hôm nay MỌI kết quả tool bị ghi 300 ký tự vào log (`agent-step-observer.ts:106-116`) và 500 ký tự vào trace (giữ 7 ngày, hiện trên dashboard). Với sao kê, đó là tên + số tài khoản.
  - `doc_file` phải được đánh dấu nhạy cảm: chỉ log định dạng, cỡ, số trang, số ký tự, tiền tố hash.
  - Không bao giờ log `href` (ai có link là tải được).
- **Prompt injection**:
  - Không ghi chữ trích ra vào `messages`; bọc nonce mỗi lần đọc.
  - Nonce là mức rủi ro repo đã chấp nhận cho `web_fetch`. Tài liệu thêm ba điểm: soạn riêng cho bot, dài, nằm cạnh dữ liệu nhạy cảm.

Phát hiện phụ (ngoài phạm vi, cần xử lý riêng): log prod đang ở mức debug và ghi NGUYÊN VĂN câu trả lời của bot. Câu bot dịch giấy tờ nhập học đã nằm trong file log, kèm số hộ chiếu.

## 9. Phụ thuộc mới / thay đổi

| Gói | Bản | Ghi chú |
|---|---|---|
| unpdf | 1.9.1 -> 2.x | bắt buộc cho OCR; đòi Node >= 24 |
| @napi-rs/canvas | 1.1.1 | +32 MB image, không có script cài |
| word-extractor | 1.0.4 | MIT, xuất bản 2021, 1 maintainer, 0 advisory; chỉ chạy sau bộ kiểm CFB, trong tiến trình con |
| pdfjs-dist (hoặc cmaps chép riêng) | - | CMap cho chữ Hàn/Trung/Nhật; 37,6 MB nếu cài cả gói |

## 10. Câu hỏi cần user chốt trước khi lên plan

1. **Cache chữ đã trích**: hết hạn sau bao lâu KHÔNG ai đọc (đề xuất 24 giờ, trần cứng 7 ngày)?
2. **Vá lỗ PDF bom ở Kho tri thức** chung trong đợt này (dùng chung bộ chạy tiến trình con)? Đây là sửa code đang chạy nên cần duyệt.
3. **Sau khi đọc tài liệu trong một lượt, có tạm tắt các tool ghi bền / gửi ra ngoài không** (`save_memory`, `schedule_task`, tool MCP)? Đề xuất: KHÔNG ở đợt 1, cho nhất quán với `web_fetch`; ghi rủi ro lại.
4. **Trần OCR mặc định**: 5 trang mỗi file?
5. **Tải sớm lúc nhận** cho tin 1-1 / có @mention?
6. **Log debug lộ nội dung** (phát hiện phụ): xử lý trong đợt này hay tách việc riêng?

## 11. Trả lời của user (2026-11-17)

| # | Chốt | Ghi chú |
|---|---|---|
| 1 | Cache chữ: trượt 24 giờ + trần cứng 7 ngày | user hỏi lại nghĩa "trần cứng" - đã giải thích, chờ xác nhận |
| 2 | Vá lỗ PDF bom ở Kho tri thức trong đợt này | dùng chung bộ chạy tiến trình con |
| 3 | LÀM NGAY việc tắt tool ghi bền / tác động ra ngoài sau khi đọc tài liệu trong lượt | "đừng để nợ kỹ thuật". Phạm vi đề xuất ở mục 12 |
| 4 | Trần OCR | user hỏi file vài chục trang thì sao - phương án ở mục 12, chờ xác nhận |
| 5 | Tải + trích sẵn lúc nhận cho tin 1-1 / có @mention | |
| 6 | Log debug lộ nội dung: tách việc riêng | |

## 12. Làm rõ sau trả lời

### Trần cứng 7 ngày
Hạn trượt tự gia hạn mỗi lần đọc. Không có trần thì một sao kê được hỏi tới mỗi ngày một lần sẽ nằm trong DB vô thời hạn. Trần cứng là tuổi tối đa tính từ lúc GỬI, bất kể đọc bao nhiêu lần. Quá 7 ngày thì xóa cả chữ đã trích lẫn `href`/metadata: file coi như hết hạn, bot nhờ gửi lại. Thẻ tên file trong lịch sử và câu trả lời của bot vẫn theo vòng đời lịch sử.

Vì sao 7: link Zalo dưới 7 ngày tải được 835/835, từ ngày 7 trở đi bắt đầu chết. Quá mốc đó không còn đảm bảo tải lại được. 7 ngày cũng trùng `MEDIA_RETENTION_DAYS` của ảnh, để ảnh và file kể cùng một câu chuyện. Chỉnh được trên dashboard.

Ví dụ: gửi file thứ Hai 9h, hỏi tới 10h, chiều thứ Ba hỏi tiếp.
- Từ 10h thứ Hai cache sống tới 10h thứ Ba (24 giờ không ai đọc) thì rơi.
- Chiều thứ Ba hỏi lại: link còn sống, tool tải + trích lại trong suốt. Riêng trang OCR sẽ tốn vision lại.
- Từ 9h thứ Hai tuần sau: hết hạn hẳn.

### File quét vài chục trang
Trần OCR chỉ áp cho trang KHÔNG có lớp chữ. PDF số (đa số văn bản) không bị trần này; chỉ có trần ký tự mỗi lần đọc + đọc tiếp bằng `tuKyTu`.

Với PDF quét dài, đề xuất:
- **OCR theo dải trang, tăng dần**: tải sớm OCR 5 trang đầu. Tool nhận thêm `trang` (vd "6-15"); trang OCR rồi cache lại, đọc lại không tốn thêm. Đầu kết quả luôn ghi "đã OCR 1-5/40, gọi lại với trang=6-15 để đọc tiếp", để model tự đọc thêm khi câu hỏi cần (tóm tắt cả file) và không tốn khi câu hỏi chỉ về trang đầu.
- **Trần mỗi file** (đề xuất 50 trang) + **trần trang OCR mỗi người mỗi ngày** (chống một người dội file 300 trang). Vision chạy song song 2-3 trang mỗi lúc.
- Ước lượng (CẦN ĐO): khoảng 2.400 token vào + 1-1,5K token ra mỗi trang. 40 trang khoảng 100K vào + 50K ra, vài phút một lượt. Câu "trấn an khi bắt chờ" có sẵn lo phần chờ.
- Vượt trần mỗi file: nói rõ "file 120 trang, mình đọc được tới trang 50", gợi ý người dùng chỉ ra trang cần.

### Phạm vi tắt tool sau khi đọc tài liệu (quyết định 3)
- Từ step ngay sau khi `doc_file` trả nội dung tới hết lượt, bỏ qua `prepareStep` `activeTools`: `save_memory`, `verbatim_note`, `schedule_task`, `tag_member`, mọi tool MCP. Đây là các tool ghi bền hoặc tác động tới người khác / hệ thống ngoài.
- GIỮ: `web_search`/`web_fetch` (ca thật: đọc công văn rồi tìm văn bản gốc trên web), tool tạo file / gửi file (kết quả về chính thread đang hỏi), `read_image`, `kb_search`.
- Rủi ro còn lại ghi rõ: `web_fetch` tới URL do tài liệu xúi có thể làm kênh rò dữ liệu - cùng mức đã chấp nhận cho nội dung web.
- Hệ quả phải xử lý: ca "đọc lịch trong file rồi đặt nhắc / ghi nhớ" không làm trọn trong một lượt. Bot chép các mốc vào câu trả lời; người dùng xác nhận ở tin sau thì lượt đó đặt lịch từ câu trả lời của bot, KHÔNG đọc lại file (đọc lại là tắt tool lần nữa). Persona thêm một dòng cho luật này; kết quả tool báo rõ tool nào đang tạm tắt và vì sao. Đây cũng là chỗ người thật nhìn thấy đúng thứ sắp được ghi.
